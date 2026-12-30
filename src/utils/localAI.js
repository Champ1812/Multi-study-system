import { env, pipeline } from '@huggingface/transformers'

const MODEL_ID = 'Xenova/LaMini-Flan-T5-78M'
let generatorPromise
let embeddingPromise
const listeners = new Set()
let status = { label: 'Ready', mode: 'Fast Mode', progress: null }

env.allowLocalModels = true
env.useBrowserCache = true

async function getEmbeddingPipeline() {
  if (!embeddingPromise) {
    embeddingPromise = pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8', device: 'wasm' })
      .catch(error => {
        embeddingPromise = null
        throw error
      })
  }
  return embeddingPromise
}

async function textEmbedding(text) {
  const extractor = await getEmbeddingPipeline()
  const tensor = await extractor(text, { pooling: 'mean', normalize: true })
  let values = tensor.tolist()
  while (Array.isArray(values?.[0])) values = values[0]
  return values
}

function cosineSimilarity(left, right) {
  if (!left?.length || left.length !== right?.length) return null
  let dot = 0, leftNorm = 0, rightNorm = 0
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index]
    leftNorm += left[index] ** 2
    rightNorm += right[index] ** 2
  }
  return leftNorm && rightNorm ? dot / Math.sqrt(leftNorm * rightNorm) : null
}

export function setAIStatusListener(listener) {
  listeners.add(listener)
  listener(status)
  return () => listeners.delete(listener)
}

function updateStatus(next) {
  status = { ...status, ...next }
  listeners.forEach((listener) => listener(status))
}

async function webGPUAvailable() {
  try {
    return typeof navigator !== 'undefined' && 'gpu' in navigator && Boolean(await navigator.gpu.requestAdapter())
  } catch {
    return false
  }
}

export async function ensureLocalAI() {
  if (generatorPromise) return generatorPromise
  generatorPromise = (async () => {
    const gpu = await webGPUAvailable()
    updateStatus({ label: gpu ? 'Downloading AI Model (once)…' : 'Fast Mode', mode: gpu ? 'WebGPU' : 'WASM', progress: 0 })
    const progressCallback = (p) => {
      if (typeof p?.progress === 'number') updateStatus({ progress: Math.max(0, Math.min(100, p.progress)) })
    }
    try {
      if (gpu) {
        try {
          return await pipeline('text2text-generation', MODEL_ID, { dtype: 'q4', device: 'webgpu', progress_callback: progressCallback })
        } catch {
          // Try WASM below.
        }
      }
      return await pipeline('text2text-generation', MODEL_ID, { dtype: 'q4', device: 'wasm', progress_callback: progressCallback })
    } catch {
      updateStatus({ label: 'Fast Mode', mode: 'Built-in explanation engine', progress: null })
      return null
    }
  })()

  const generator = await generatorPromise
  if (generator) updateStatus({ label: 'Ready', mode: await webGPUAvailable() ? 'WebGPU · cached' : 'WASM · cached', progress: null })
  return generator
}

function field(prompt, name) {
  const match = prompt.match(new RegExp(`${name}:\\s*([^\\n]+)`, 'i'))
  return match?.[1]?.trim() || ''
}

function sentence(text) {
  const cleaned = text.trim().replace(/[.;]\s*[.;]/g, '.').replace(/^[•*-]\s*/, '').replace(/\s+/g, ' ')
  if (!cleaned) return ''
  const match = cleaned.match(/^[\s\S]*?[.!?](?=\s|$)/)
  const complete = match?.[0] || cleaned
  return /[.!?]$/.test(complete) ? complete : `${complete}.`
}

function cardFacts(card) {
  if (card.bullets?.length) return card.bullets.map(sentence).filter(Boolean).slice(0, 3)
  if (card.type === 'quiz') {
    const correct = card.options?.[card.correct] || ''
    return [sentence(card.question), sentence(`Correct answer: ${correct}`), sentence(`Remember this result: ${correct}`)].filter(Boolean)
  }
  if (card.type === 'written') {
    const rubric = card.rubricAnswer || ''
    const concepts = card.keyConcepts?.length ? card.keyConcepts : [rubric]
    return [sentence(card.question), ...concepts.slice(0, 2).map(sentence)].filter(Boolean)
  }
  const answer = card.answer || ''
  return [sentence(card.question), sentence(answer), sentence(`Key fact: ${answer}`)].filter(Boolean)
}

export function buildCardWelcome(card, subjectName) {
  const facts = cardFacts(card)
  const summary = sentence(card.answer || card.rubricAnswer || card.bullets?.[0] || card.options?.[card.correct] || card.title || card.question || card.topic)
  const takeaways = facts.slice(0, 3)
  while (takeaways.length < 3) takeaways.push(sentence(card.answer || card.rubricAnswer || card.question || card.title || card.topic))
  const terms = (card.keyConcepts || []).slice(0, 3)
  const examTip = terms.length
    ? `Exam tip: Use the exact terms ${terms.join(', ')} when you explain ${card.topic || subjectName}.`
    : `Exam tip: Answer the prompt directly, then support it with this card's key fact: ${sentence(card.answer || card.rubricAnswer || card.bullets?.[0] || card.title || card.topic)}`
  return `Summary: ${summary}\n${takeaways.map(fact => `• ${fact}`).join('\n')}\n${examTip}`
}

function promptFacts(prompt) {
  const question = field(prompt, 'Question')
  const answer = field(prompt, 'Correct answer') || field(prompt, 'Answer')
  const concept = field(prompt, 'Concept')
  const bullets = field(prompt, 'Bullets').split(/[;|]\s*/).filter(Boolean)
  const facts = bullets.length ? bullets : [answer || concept || question].filter(Boolean)
  while (facts.length < 3 && facts.length) facts.push(facts[0])
  return facts.slice(0, 3).map(sentence)
}

export function contextFallback(prompt) {
  const subject = field(prompt, 'Subject')
  const topic = field(prompt, 'Topic') || 'this topic'
  const request = field(prompt, 'Student request')
  const lower = request.toLowerCase()
  const question = field(prompt, 'Question')
  const answer = field(prompt, 'Correct answer') || field(prompt, 'Answer')
  const concept = field(prompt, 'Concept')
  const facts = promptFacts(prompt)
  const fact = answer || concept || facts[0] || question || topic
  let summary
  let bullets = facts
  let examTip = `Exam tip: State ${fact} clearly, then connect it to ${topic}.`

  if (lower.includes('real-world') || lower.includes('example')) {
    const scenarios = subject.toLowerCase().includes('geometry') ? 'a builder measuring a room' :
      subject.toLowerCase().includes('algebra') ? 'comparing two phone plans' :
        subject.toLowerCase().includes('chemistry') ? 'following a recipe while tracking atoms' :
          subject.toLowerCase().includes('earth') ? 'tracking water through a local storm' :
            subject.toLowerCase().includes('history') ? 'a community responding to a new law' :
              subject.toLowerCase().includes('english') ? 'an author choosing evidence for an argument' :
                subject.toLowerCase().includes('spanish') ? 'ordering food and explaining a preference' :
                  'solving a practical problem in class'
    summary = `In ${scenarios}, ${topic} helps explain ${fact}`
    examTip = `Exam tip: Name the real situation and identify the exact ${topic} idea it demonstrates.`
  } else if (lower.includes('memory') || lower.includes('trick')) {
    const terms = `${question} ${answer} ${concept}`.match(/\b[A-Za-z][A-Za-z-]{3,}\b/g) || []
    const keyTerms = [...new Set(terms.filter(word => !['what', 'which', 'when', 'that', 'with', 'from'].includes(word.toLowerCase())))].slice(0, 3)
    const hook = keyTerms.length ? keyTerms.join(' → ') : topic
    summary = `Picture ${hook} as a quick visual sequence to recall ${topic}`
    bullets = facts.map((item, index) => `${['First', 'Next', 'Then'][index]}: ${item}`)
    examTip = `Exam tip: Rebuild the ${hook} sequence before you write the answer.`
  } else if (lower.includes('12') || lower.includes('simpl')) {
    const analogy = subject.toLowerCase().includes('geometry') ? 'matching puzzle pieces' :
      subject.toLowerCase().includes('algebra') ? 'a balanced scale' :
        subject.toLowerCase().includes('chemistry') ? 'a recipe where ingredients get rearranged' :
          subject.toLowerCase().includes('history') ? 'a chain of choices and consequences' :
            'a familiar everyday process'
    summary = `Think of ${topic} like ${analogy}: ${fact}`
    examTip = `Exam tip: Explain ${topic} in your own words, then use this fact: ${fact}`
  } else if (lower.includes('visual diagram')) {
    summary = `${topic} can be understood through these card facts: ${fact}`
  } else {
    summary = `${topic}: ${fact}`
  }

  while (bullets.length < 3) bullets.push(facts[0] || sentence(fact))
  return `Summary: ${sentence(summary)}\n${bullets.slice(0, 3).map(item => `• ${sentence(item)}`).join('\n')}\n${sentence(examTip)}`
}

function conciseVisualAnswer(text, prompt) {
  const lines = text
    .replace(/[.;]\s*[.;]/g, '.')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !/^(Subject|Topic|Student request|Question|Concept|Bullets|Notes|Answer|Return):/i.test(line))
  const clean = lines.join('\n').trim()
  if (!clean || /(Imagine explaining|Student request|Return three|Subject:|Topic:)/i.test(clean)) {
    return contextFallback(prompt)
  }
  const bulletLines = lines.filter(line => /^[-•]/.test(line)).map(sentence).slice(0, 3)
  const proseLines = lines.filter(line => !/^[-•]/.test(line))
  const summaryLine = proseLines.find(line => !/^exam tip:/i.test(line)) || ''
  const examTip = proseLines.find(line => /^exam tip:/i.test(line))
  const summary = sentence(summaryLine.replace(/^(Summary|TL;DR):\s*/i, ''))
  if (!summary || /(?:\.\.\.|…)$/.test(summaryLine) || bulletLines.some(line => /(?:\.\.\.|…)$/.test(line))) return contextFallback(prompt)
  const fallbacks = promptFacts(prompt)
  while (bulletLines.length < 3) bulletLines.push(sentence(fallbacks[bulletLines.length] || summary))
  return `Summary: ${summary}\n${bulletLines.slice(0, 3).map(line => `• ${line}`).join('\n')}\n${examTip ? sentence(examTip) : contextFallback(prompt).split('\n').at(-1)}`
}

export async function generateLocalAnswer(prompt) {
  let generator
  try {
    generator = await Promise.race([
      ensureLocalAI(),
      new Promise((resolve) => setTimeout(() => resolve(null), 6000)),
    ])
  } catch {
    generator = null
  }
  if (!generator) return contextFallback(prompt)

  try {
    const result = await Promise.race([
      generator(prompt, { max_new_tokens: 180, temperature: 0.7, repetition_penalty: 1.15 }),
      new Promise((resolve) => setTimeout(() => resolve(null), 8000)),
    ])
    const text = result?.[0]?.generated_text
    if (text && text.trim()) return conciseVisualAnswer(text, prompt)
    return contextFallback(prompt)
  } catch {
    return contextFallback(prompt)
  }
}

export async function gradeWrittenAnswer(userAnswer, rubricAnswer, keyConcepts = [], type = 'short') {
  const normalize = (value) => value.toLowerCase()
    .replace(/\bnon[-\s]+included\b/g, ' outside ')
    .replace(/\bnot\s+included\b/g, ' outside ')
    .replace(/\bincluded\b/g, ' between ')
    .replace(/\b(?:only\s+)?one\s+possible\s+triangle\b/g, ' unique triangle ')
    .replace(/\b(?:two\s+different|two)\s+triangles?\b/g, ' ambiguous case ')
    .replace(/\bunique\s+triangle\b/g, ' unique triangle ')
    .replace(/\bambiguous\s+(?:case|triangle)\b/g, ' ambiguous case ')
    .replace(/\b(congruent|congruence|equal|equals|same|identical)\b/g, ' equal ')
    .replace(/\b(match|matches|matching|matched)\b/g, ' equal ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const stem = (word) => {
    if (word.startsWith('ambigu')) return 'ambigu'
    if (word.length > 5 && word.endsWith('ies')) return `${word.slice(0, -3)}y`
    if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3)
    if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2)
    if (word.length > 4 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
    return word
  }
  const tokenize = (value) => [...new Set(normalize(value).split(' ').map(stem).filter(Boolean))]
  const stopWords = new Set(['a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'is', 'it', 'of', 'on', 'or', 'that', 'the', 'this', 'to', 'was', 'were', 'which', 'with'])
  const answerWords = tokenize(userAnswer)
  const rubricWords = tokenize(rubricAnswer).filter(word => word.length > 2 && !stopWords.has(word))
  const answerSet = new Set(answerWords)
  const concepts = (keyConcepts.length ? keyConcepts : [rubricAnswer])
    .filter(Boolean)
    .map((text) => {
      const words = tokenize(text).filter(word => word.length > 2 && !stopWords.has(word))
      const matches = words.filter(word => answerSet.has(word)).length
      const matched = Boolean(words.length && matches / words.length >= 0.6)
      return { text, matched }
    })
  const coreWords = rubricWords.length
    ? rubricWords
    : [...new Set(keyConcepts.flatMap(tokenize).filter(word => word.length > 2 && !stopWords.has(word)))]
  const overlap = coreWords.length
    ? coreWords.filter(word => answerSet.has(word)).length / coreWords.length
    : 0
  const stripEquivalentNegation = value => value.toLowerCase().replace(/\bnon[-\s]+included\b/g, 'outside').replace(/\bnot\s+included\b/g, 'outside')
  const hasNegation = value => /\b(?:not|never|no|cannot|can't|doesn't|does\s+not|isn't|aren't|without)\b/.test(stripEquivalentNegation(value))
  const oppositePairs = [['increase','decrease'],['before','after'],['inside','outside'],['outside','between'],['accept','reject'],['cause','prevent'],['positive','negative'],['higher','lower'],['more','less'],['gain','lose'],['true','false'],['unique','ambiguous']]
  const polarityAnswer=normalize(userAnswer)
  const polarityRubric=normalize(rubricAnswer)
  const phraseEquivalent = (left, right) => (left.test(userAnswer) && right.test(rubricAnswer)) || (right.test(userAnswer) && left.test(rubricAnswer))
  const paraphraseEquivalent =
    phraseEquivalent(/\bunique triangle\b/i, /\b(?:only\s+)?one possible triangle\b/i) ||
    phraseEquivalent(/\bambiguous case\b/i, /\btwo different triangles?\b/i)
  const includes = (text,word) => new RegExp(`\\b${word}\\w*\\b`,'i').test(text)
  const polarityPair = oppositePairs.find(([positive,negative])=>
    (includes(polarityRubric,positive)&&!includes(polarityRubric,negative)&&includes(polarityAnswer,negative)&&!includes(polarityAnswer,positive))||
    (includes(polarityRubric,negative)&&!includes(polarityRubric,positive)&&includes(polarityAnswer,positive)&&!includes(polarityAnswer,negative)))
  const contrastsIncludedAndOutside = ['between','outside'].every(term=>includes(polarityAnswer,term)&&includes(polarityRubric,term))
  const negationMismatch = hasNegation(userAnswer)!==hasNegation(rubricAnswer)&&!contrastsIncludedAndOutside
  const polarityAlert = negationMismatch||Boolean(polarityPair)
    ? `⚠️ Logic / Polarity Check: Your response may reverse whether the idea is ${polarityPair?.[0]||'affirmed'} or ${polarityPair?.[1]||'negated'}. Compare it with the rubric before finalizing.`
    : ''
  let semanticSimilarity = null
  if (userAnswer.trim() && rubricAnswer.trim()) {
    try {
      const embeddings = await Promise.race([
        Promise.all([textEmbedding(userAnswer),textEmbedding(rubricAnswer)]),
        new Promise(resolve => setTimeout(() => resolve(null), 2500)),
      ])
      if (embeddings) semanticSimilarity = cosineSimilarity(embeddings[0],embeddings[1])
    } catch {
      semanticSimilarity = null
    }
  }
  const semanticPercent = semanticSimilarity===null
    ? Math.round(overlap*100)
    : Math.max(0,Math.min(100,Math.round(((semanticSimilarity-0.2)/0.65)*100)))
  const accuracyMeaning = Math.round(semanticPercent*0.8+overlap*100*0.2)
  const wordCount = userAnswer.trim().split(/\s+/).filter(Boolean).length
  const hasReasoning = /\b(because|therefore|so that|this means|for example|as a result|which shows|since)\b/i.test(userAnswer)
  const explanationDepth = Math.min(100,Math.max(20,wordCount>=30?88:wordCount>=18?76:wordCount>=10?62:wordCount>=5?48:30)+(hasReasoning?12:0))
  const keyConceptScore = concepts.length?Math.round(concepts.filter(concept=>concept.matched).length/concepts.length*100):Math.round(overlap*100)
  let score = answerWords.length
    ? Math.round(accuracyMeaning*0.5+explanationDepth*0.2+keyConceptScore*0.3)
    : 0
  if(paraphraseEquivalent&&!polarityAlert) score=Math.max(score,95)
  if (overlap>=0.7&&!polarityAlert) score=100
  if (polarityAlert) score=Math.min(score,49)
  const missed = concepts.filter((concept) => !concept.matched).map((concept) => concept.text)
  const tip = polarityAlert
    ? 'Recheck the direction of your claim. A small negation or reversed relationship can change the whole meaning.'
    : missed.length
    ? `You covered ${concepts.length - missed.length} of ${concepts.length} key ideas. Add or clarify ${missed.slice(0, 2).join(' and ')} to strengthen your response.`
    : score >= 85
      ? 'You included the key ideas and connected them to the rubric. Tighten any extra wording so your reasoning is even easier to follow.'
      : 'Your response is on the right track, but it needs more detail from the rubric. Explain how the key ideas connect to the question.'
  const baseXp = type === 'long' ? 60 : 30
  return {
    score,
    xp: Math.round(baseXp * score / 100),
    passed: score >= 85,
    concepts,
    polarityAlert,
    semanticAvailable: semanticSimilarity!==null,
    scorecard: [
      {label:'Accuracy & Meaning',score:accuracyMeaning},
      {label:'Explanation Depth',score:explanationDepth},
      {label:'Key Concepts',score:keyConceptScore},
    ],
    tip,
    modelAnswer: rubricAnswer,
    type,
  }
}

export async function gradeTeachingExplanation(explanation, card) {
  const facts = card.bullets?.length ? card.bullets : [card.answer || card.rubricAnswer || card.options?.[card.correct] || '']
  const rubric = facts.filter(Boolean).join(' ')
  const concepts = card.keyConcepts?.length ? card.keyConcepts : facts.filter(Boolean)
  const grade = await gradeWrittenAnswer(explanation, rubric, concepts, 'short')
  const words = explanation.trim().split(/\s+/).filter(Boolean)
  const clarity = Math.min(100, 50 + (words.length >= 12 ? 25 : words.length >= 6 ? 12 : 0) + (/\b(because|so|for example|this means)\b/i.test(explanation) ? 25 : 0))
  const score = Math.round(grade.score * 0.8 + clarity * 0.2)
  const feedback = score >= 85
    ? 'Your explanation includes the important ideas and is easy to follow. A curious student could use this to understand the concept.'
    : `Your explanation covered ${grade.concepts.filter(concept => concept.matched).length} key ideas. Add one missing fact and explain how it connects to ${card.topic || card.title || 'the topic'}.`
  return { ...grade, score, clarity, feedback }
}

export async function enhanceConceptWithAI(subject, topic, text) {
  const generator = await ensureLocalAI()
  if (!generator) return null
  const result = await generator(`Subject: ${subject}\nTopic: ${topic}\nNotes: ${text}\nReturn three concise study bullets, one per line.`, { max_new_tokens: 100, temperature: 0.5 })
  const bullets = (result?.[0]?.generated_text || '').split(/\n|(?<=[.!?])\s+/).map((line) => line.replace(/^[-*\d.)\s]+/, '').trim()).filter(Boolean)
  return bullets.slice(0, 3)
}

function splitUniqueFacts(notes) {
  const stop = new Set(['a','about','after','again','also','among','an','and','are','as','at','because','before','being','between','by','could','does','for','from','have','in','into','is','it','of','on','or','over','the','their','there','these','they','this','those','through','to','under','very','were','which','while','with','would'])
  const cleanNotes = notes
    .replace(/\\\(|\\\)|\\\[|\\\]/g, '')
    .replace(/\\text\s*\{([^}]+)\}/g, '$1')
    .replace(/\\frac\s*\{([^}]+)\}\s*\{([^}]+)\}/g, '$1 ÷ $2')
    .replace(/\\times\b|\\cdot\b/g, '×')
    .replace(/\\pi\b/g, 'π')
    .replace(/\\sqrt\b/g, '√')
    .replace(/\\geq?\b/g, '≥')
    .replace(/\\leq?\b/g, '≤')
    .replace(/\\neq\b/g, '≠')
    .replace(/\\[a-zA-Z]+/g, '')
    .replace(/\^2\b/g, '²')
    .replace(/[{}]/g, '')
  const entries = cleanNotes
    .replace(/^#{1,6}\s+.+$/gm, '\n')
    .split(/\n+|;\s*(?=[A-Z0-9])|(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map(value => value.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/\s+/g, ' ').trim())
    .filter(value => value.length > 5)
  const facts = []
  const signatures = []
  for (const fact of entries) {
    const words = fact.toLowerCase().replace(/[^a-z0-9²√π=+\-*/\s]/g, ' ').split(/\s+/)
      .filter(word => word.length > 1 && !stop.has(word))
    const signature = new Set(words)
    if (!signature.size) continue
    const duplicate = signatures.some(previous => {
      const overlap = [...signature].filter(word => previous.has(word)).length
      return overlap / Math.max(signature.size, previous.size) >= 0.88
    })
    if (duplicate) continue
    facts.push(fact.replace(/[.!?]+$/, ''))
    signatures.push(signature)
  }
  return facts
}

function finishSentence(text) {
  const clean = text.trim().replace(/[.!?]+$/, '')
  return clean ? `${clean}.` : ''
}

function factCardCopy(fact, unit) {
  const definition = fact.match(/^([^:=]{2,70})\s*[:=]\s*(.+)$/)
  if (definition) {
    const term = definition[1].trim()
    const meaning = definition[2].trim()
    return {
      question: `What does ${term} mean in ${unit}?`,
      answer: `${term} describes ${meaning}.`,
      focus: term,
    }
  }
  const causal = fact.match(/^(.+?)\s+(causes|creates|forms|produces|converts|requires|contains|includes|measures|describes|represents|equals|increases|decreases|captures|releases|stores|transfers|carries|reduces)\s+(.+)$/i)
  if (causal) {
    const [, subject, verb, object] = causal
    const verbForms = { causes: 'cause', creates: 'create', forms: 'form', produces: 'produce', converts: 'convert', requires: 'require', contains: 'contain', includes: 'include', measures: 'measure', describes: 'describe', represents: 'represent', equals: 'equal', increases: 'increase', decreases: 'decrease', captures: 'capture', releases: 'release', stores: 'store', transfers: 'transfer', carries: 'carry', reduces: 'reduce' }
    const questionVerb = verbForms[verb.toLowerCase()] || verb.toLowerCase()
    const conversion = verb.toLowerCase() === 'converts' ? object.match(/^(.+?)\s+into\s+(.+)$/i) : null
    const passiveVerb = { causes: 'caused', creates: 'created', forms: 'formed', produces: 'produced', captures: 'captured', releases: 'released', stores: 'stored', transfers: 'transferred', carries: 'carried', reduces: 'reduced' }[verb.toLowerCase()]
    let answer
    if (conversion) answer = `The process changes ${conversion[1]} into ${conversion[2]}: ${subject.trim()} performs that conversion.`
    else if (passiveVerb) answer = `${object.trim()} is ${passiveVerb} by ${subject.trim()}.`
    else if (['causes', 'creates', 'forms', 'produces'].includes(verb.toLowerCase())) answer = `${object.trim()} is produced by ${subject.trim()}.`
    else if (['requires', 'contains', 'includes'].includes(verb.toLowerCase())) answer = `${subject.trim()} needs or includes ${object.trim()}.`
    else answer = `${object.trim()} is the quantity or relationship described by ${subject.trim()}.`
    return {
      question: `What does ${subject.trim()} ${questionVerb} in ${unit}?`,
      answer,
      focus: subject.trim(),
    }
  }
  const definitionSentence = fact.match(/^(.+?)\s+(is|are|means|refers to)\s+(.+)$/i)
  if (definitionSentence) {
    const [, subject, , meaning] = definitionSentence
    return {
      question: `How do the notes define ${subject.trim()}?`,
      answer: `In ${unit}, ${subject.trim()} is described as ${meaning.trim()}.`,
      focus: subject.trim(),
    }
  }
  const why = fact.match(/^(.+?)\s+(because|since)\s+(.+)$/i)
  if (why) {
    return {
      question: `Why does this happen in ${unit}: ${why[1].trim()}?`,
      answer: `${why[3].trim()} is the reason ${why[1].trim()}.`,
      focus: why[1].trim(),
    }
  }
  return {
    question: `What key fact do the notes give about ${unit}?`,
    answer: finishSentence(fact),
    focus: unit,
  }
}

function shuffledOptions(answer, distractors) {
  const values = [...new Set([answer, ...distractors].filter(Boolean))]
  if (values.length < 4) return null
  const options = values.slice(0, 4)
  for (let index = options.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1))
    ;[options[index], options[other]] = [options[other], options[index]]
  }
  return { options, correct: options.indexOf(answer) }
}

function numericStemOptions(answer, distractors) {
  const options = new Set([answer, ...distractors.map(String)])
  let replacement = Number(answer) + 1
  while (options.size < 4) {
    options.add(String(replacement))
    replacement += 1
  }
  return shuffledOptions(answer, [...options].slice(1))
}

function randomIntDifferent(minimum, maximum, previous) {
  const count = maximum - minimum + 1
  let value = minimum + Math.floor(Math.random() * count)
  if (value === previous) value = minimum + ((value - minimum + 1) % count)
  return value
}

function triangleProblem(previous) {
  const triples = [[5, 12, 13], [8, 15, 17], [7, 24, 25]]
  const available = triples.filter(([a, b]) => a !== previous?.a || b !== previous?.b)
  const [a, b, c] = available[Math.floor(Math.random() * available.length)]
  const distractors = [a + b, c * c, Math.abs(b - a), a * a + b * b]
    .filter(value => value !== c)
  const choices = numericStemOptions(String(c), distractors)
  return {
    stemKind: 'right-triangle',
    stemData: { a, b, c },
    question: `A right triangle has legs ${a} and ${b} units. What is the length of its hypotenuse?`,
    answer: `The hypotenuse is ${c} units because ${a}² + ${b}² = ${a * a + b * b}, and √${a * a + b * b} = ${c}.`,
    ...choices,
    visualDiagram: true,
  }
}

function triangleCongruenceProblem(previous) {
  const a = randomIntDifferent(3, 8, previous?.a)
  const b = a + 2 + Math.floor(Math.random() * 4)
  const c = b + 1 + Math.floor(Math.random() * 4)
  return {
    stemKind: 'triangle-congruence',
    stemData: { a, b, c },
    question: `Two triangles have corresponding side lengths ${a}, ${b}, and ${c} cm. Which congruence criterion proves the triangles congruent?`,
    answer: `SSS proves congruence because all three pairs of corresponding sides have equal lengths: ${a}, ${b}, and ${c} cm.`,
    ...shuffledOptions('SSS', ['SAS', 'ASA', 'AAS']),
    visualDiagram: true,
  }
}

function specialTriangleProblem(kind, previous) {
  if (kind === 'triangle-45-45-90') {
    const leg = randomIntDifferent(2, 9, previous?.a)
    return {
      stemKind: kind,
      stemData: { a: leg, b: leg, c: `${leg}√2` },
      question: `A 45-45-90 triangle has legs of ${leg} units. Find the exact hypotenuse.`,
      answer: `The hypotenuse is ${leg}√2 units: in a 45-45-90 triangle, both legs are equal and the hypotenuse is a leg times √2.`,
      ...shuffledOptions(`${leg}√2`, [`${leg}`, `${2 * leg}`, `${leg}√3`]),
      visualDiagram: true,
    }
  }
  const shortLeg = randomIntDifferent(2, 9, previous?.a)
  return {
    stemKind: kind,
    stemData: { a: shortLeg, b: `${shortLeg}√3`, c: 2 * shortLeg },
    question: `A 30-60-90 triangle has a short leg of ${shortLeg} units. Find the exact long leg and hypotenuse.`,
    answer: `The long leg is ${shortLeg}√3 units and the hypotenuse is ${2 * shortLeg} units, using the ratio 1 : √3 : 2.`,
    ...shuffledOptions(`${shortLeg}√3 and ${2 * shortLeg}`, [`${shortLeg} and ${2 * shortLeg}`, `${2 * shortLeg}√3 and ${shortLeg}`, `${shortLeg}√2 and ${shortLeg}√3`]),
    visualDiagram: true,
  }
}

function circleProblem(previous) {
  const radius = randomIntDifferent(2, 10, previous?.radius)
  const area = 4 * radius * radius
  const circumference = 2 * radius
  const choices = shuffledOptions(`${circumference}π`, [`${radius}π`, `${area}π`, `${4 * radius}π`])
  return {
    stemKind: 'circle-circumference',
    stemData: { radius },
    question: `A circle has a radius of ${radius} units. What is its exact circumference in terms of π?`,
    answer: `The circumference is ${circumference}π units because C = 2πr and r = ${radius}.`,
    ...choices,
    visualDiagram: true,
  }
}

function equationProblem(previous) {
  const x = randomIntDifferent(2, 9, previous?.x)
  const coefficient = 2 + Math.floor(Math.random() * 5)
  const constant = 1 + Math.floor(Math.random() * 9)
  const result = coefficient * x + constant
  const choices = numericStemOptions(String(x), [String(x + 1), String(x - 1), String(result)])
  return {
    stemKind: 'linear-equation',
    stemData: { x, coefficient, constant },
    question: `A student solves ${coefficient}x + ${constant} = ${result}. What value of x makes the equation true?`,
    answer: `Subtract ${constant} from both sides and divide by ${coefficient}; x = ${x}.`,
    ...choices,
    visualDiagram: true,
  }
}

function ratioProblem(previous) {
  const batches = randomIntDifferent(2, 8, previous?.batches)
  const unitsPerBatch = 2 + Math.floor(Math.random() * 4)
  const total = batches * unitsPerBatch
  return {
    stemKind: 'reaction-ratio',
    stemData: { batches, unitsPerBatch, total },
    question: `A balanced reaction requires ${unitsPerBatch} units of a reactant per batch. How many units are needed for ${batches} batches?`,
    answer: `${batches} × ${unitsPerBatch} = ${total}, so ${total} reactant units are needed.`,
    ...numericStemOptions(String(total), [String(total + unitsPerBatch), String(total - unitsPerBatch), String(batches + unitsPerBatch)]),
    visualDiagram: true,
  }
}

function speedProblem(previous) {
  const speed = randomIntDifferent(3, 11, previous?.speed)
  const hours = 2 + Math.floor(Math.random() * 5)
  const distance = speed * hours
  return {
    stemKind: 'speed-distance',
    stemData: { speed, hours, distance },
    question: `A vehicle travels at ${speed} km/h for ${hours} hours. How far does it travel?`,
    answer: `Distance = speed × time = ${speed} × ${hours} = ${distance} km.`,
    ...numericStemOptions(String(distance), [String(distance + speed), String(distance - speed), String(speed + hours)]),
    visualDiagram: true,
  }
}

function densityProblem(previous) {
  const density = randomIntDifferent(2, 8, previous?.density)
  const volume = 2 + Math.floor(Math.random() * 9)
  const mass = density * volume
  return {
    stemKind: 'density',
    stemData: { mass, volume },
    question: `A sample has a mass of ${mass} g and a volume of ${volume} mL. What is its density?`,
    answer: `Density = mass ÷ volume = ${mass} ÷ ${volume} = ${density} g/mL.`,
    ...numericStemOptions(String(density), [String(density + 1), String(density - 1), String(mass + volume)]),
    visualDiagram: true,
  }
}

function forceProblem(previous) {
  const mass = randomIntDifferent(2, 12, previous?.mass)
  const acceleration = 2 + Math.floor(Math.random() * 9)
  const force = mass * acceleration
  return {
    stemKind: 'force',
    stemData: { mass, acceleration },
    question: `A ${mass} kg cart accelerates at ${acceleration} m/s². What net force acts on it?`,
    answer: `Newton's second law gives F = ma = ${mass} × ${acceleration} = ${force} N.`,
    ...numericStemOptions(String(force), [String(force + mass), String(force - mass), String(mass + acceleration)]),
    visualDiagram: true,
  }
}

export function generateStemProblem(context) {
  const normalized = context.toLowerCase()
  if (/45\s*[-–]\s*45\s*[-–]\s*90|45-45-90/.test(normalized)) return specialTriangleProblem('triangle-45-45-90')
  if (/30\s*[-–]\s*60\s*[-–]\s*90|30-60-90/.test(normalized)) return specialTriangleProblem('triangle-30-60-90')
  if (/pythagor|a\s*(?:\^2|²)\s*\+\s*b\s*(?:\^2|²)\s*=\s*c|right triangle/.test(normalized)) return triangleProblem()
  if (/triangle congruen|congruent triangles?/.test(normalized)) return triangleCongruenceProblem()
  if (/circumference|circle equation|area of (?:a |the )?circle/.test(normalized)) return circleProblem()
  if (/density formula|mass\s*\/\s*volume|mass\s*÷\s*volume|density\s*=\s*mass/.test(normalized)) return densityProblem()
  if (/f\s*=\s*m\s*a|force formula|newton.?s second law/.test(normalized)) return forceProblem()
  if (/mole ratio|stoichiometr|balanced chemical equation|reactant ratio|chemical equation|molecular equation|reactants? and products?/.test(normalized) || /[a-z][a-z0-9]*\s*\+\s*[a-z][a-z0-9]*.*(?:->|→|⇌)/.test(normalized)) return ratioProblem()
  if (/speed formula|distance formula|velocity formula|distance\s*=\s*(?:speed|velocity)|speed\s*=\s*distance/.test(normalized)) return speedProblem()
  if (/linear equation|quadratic equation|algebra equation/.test(normalized) || (/algebra/.test(normalized) && /[=]/.test(normalized)) || /solve.{0,40}\bx\b/i.test(normalized)) return equationProblem()
  return null
}

function stemConceptBullets(problem) {
  const data = problem.stemData
  const formulaByKind = {
    'right-triangle': `Pythagorean theorem: a² + b² = c².`,
    'triangle-congruence': 'SSS proves congruence when all three corresponding side pairs have equal lengths.',
    'triangle-45-45-90': 'In a 45-45-90 triangle, the hypotenuse is a leg multiplied by √2.',
    'triangle-30-60-90': 'The side ratio in a 30-60-90 triangle is 1 : √3 : 2.',
    'circle-circumference': 'Circumference is calculated with C = 2πr.',
    'linear-equation': 'Use inverse operations on both sides to isolate x.',
    'reaction-ratio': 'A balanced reaction keeps the reactant ratio constant between batches.',
    'speed-distance': 'Distance is speed multiplied by elapsed time.',
    density: 'Density is mass divided by volume.',
    force: "Newton's second law states F = ma.",
  }
  const resultByKind = {
    'right-triangle': `For these leg lengths, the hypotenuse is ${data.c} units.`,
    'triangle-congruence': `The matching side lengths are ${data.a}, ${data.b}, and ${data.c} cm.`,
    'triangle-45-45-90': `With a leg of ${data.a}, the exact hypotenuse is ${data.c} units.`,
    'triangle-30-60-90': `With a short leg of ${data.a}, the long leg is ${data.b} and the hypotenuse is ${data.c}.`,
    'circle-circumference': `With radius ${data.radius}, the circumference is ${2 * data.radius}π units.`,
    'linear-equation': `For ${data.coefficient}x + ${data.constant} = ${data.coefficient * data.x + data.constant}, x equals ${data.x}.`,
    'reaction-ratio': `${data.batches} batches at ${data.unitsPerBatch} units each require ${data.total} units.`,
    'speed-distance': `${data.speed} km/h for ${data.hours} hours covers ${data.distance} km.`,
    density: `${data.mass} g in ${data.volume} mL has a density of ${data.mass / data.volume} g/mL.`,
    force: `A ${data.mass} kg mass accelerating at ${data.acceleration} m/s² experiences a force of ${data.mass * data.acceleration} N.`,
  }
  return [
    `Problem values: ${Object.entries(data).map(([key, value]) => `${key} = ${value}`).join(', ')}.`,
    formulaByKind[problem.stemKind],
    resultByKind[problem.stemKind],
  ]
}

export function scaleQuizForDifficulty(card, difficulty, subjectName = '') {
  const scaled = { ...card, difficulty, hint: undefined }
  if (difficulty === 'Very Easy' || difficulty === 'Easy') {
    const correctAnswer = card.options?.[card.correct]
    const distractors = (card.options || []).filter((_, index) => index !== card.correct).slice(0, 2)
    if (correctAnswer && distractors.length) {
      const options = [correctAnswer, ...distractors]
      for (let index = options.length - 1; index > 0; index -= 1) {
        const other = Math.floor(Math.random() * (index + 1))
        ;[options[index], options[other]] = [options[other], options[index]]
      }
      scaled.options = options
      scaled.correct = options.indexOf(correctAnswer)
    }
    scaled.question = `Recall: ${card.question}`
    scaled.hint = `Hint · Start with the key idea in ${card.topic || subjectName}.`
    return scaled
  }
  if (difficulty === 'Medium') {
    scaled.question = card.stemKind ? card.question : `Apply the ${card.topic || subjectName} idea: ${card.question}`
    return scaled
  }
  let freshProblem = card.stemKind
    ? rerollStemExercise(card)
    : generateStemProblem(`${subjectName} ${card.topic || ''} ${card.question}`)
  if (!freshProblem && /geometry/i.test(subjectName)) {
    freshProblem = /circle/i.test(card.topic || card.question) ? circleProblem() : triangleProblem()
  } else if (!freshProblem && /algebra/i.test(subjectName)) {
    freshProblem = equationProblem()
  } else if (!freshProblem && /chemistry/i.test(subjectName)) {
    freshProblem = ratioProblem()
  } else if (!freshProblem && /physics/i.test(subjectName)) {
    freshProblem = speedProblem()
  }
  if (freshProblem?.options) {
    freshProblem.question = `Multi-step scenario: ${freshProblem.question} Show the formula and each calculation.`
  }
  if (freshProblem?.options) return { ...scaled, ...freshProblem, difficulty, hint: undefined }
  scaled.question = `Multi-step challenge: ${card.question} Show the reasoning that rules out the trap choices.`
  return scaled
}

export function scaleWrittenForDifficulty(card, difficulty, subjectName = '') {
  const scaled = { ...card, difficulty, hint: undefined }
  if (difficulty === 'Very Easy' || difficulty === 'Easy') {
    scaled.question = `Recall: ${card.question}`
    scaled.hint = `Hint · Start with the key idea in ${card.topic || subjectName}.`
    return scaled
  }
  if (difficulty === 'Medium') {
    scaled.question = `Apply the ${card.topic || subjectName} idea: ${card.question}`
    return scaled
  }
  let freshProblem = card.stemKind
    ? rerollStemExercise(card)
    : generateStemProblem(`${subjectName} ${card.topic || ''} ${card.question}`)
  if (!freshProblem && /geometry/i.test(subjectName)) {
    freshProblem = /circle/i.test(card.topic || card.question) ? circleProblem() : triangleProblem()
  } else if (!freshProblem && /algebra/i.test(subjectName)) {
    freshProblem = equationProblem()
  } else if (!freshProblem && /chemistry/i.test(subjectName)) {
    freshProblem = ratioProblem()
  } else if (!freshProblem && /physics/i.test(subjectName)) {
    freshProblem = speedProblem()
  }
  if (freshProblem) {
    scaled.question = `Multi-step scenario: ${freshProblem.question} Show the formula and each calculation.`
    scaled.rubricAnswer = freshProblem.answer
    scaled.keyConcepts = [freshProblem.answer.split('.')[0], ...Object.entries(freshProblem.stemData || {}).map(([key, value]) => `${key} ${value}`)]
    scaled.stemKind = freshProblem.stemKind
    scaled.stemData = freshProblem.stemData
  } else {
    scaled.question = `Multi-step written challenge: ${card.question} Support each step with evidence from ${card.topic || subjectName}.`
  }
  return scaled
}

export function rerollStemExercise(card) {
  switch (card.stemKind) {
    case 'right-triangle': return triangleProblem(card.stemData)
    case 'triangle-congruence': return triangleCongruenceProblem(card.stemData)
    case 'triangle-45-45-90': return specialTriangleProblem('triangle-45-45-90', card.stemData)
    case 'triangle-30-60-90': return specialTriangleProblem('triangle-30-60-90', card.stemData)
    case 'circle-circumference': return circleProblem(card.stemData)
    case 'linear-equation': return equationProblem(card.stemData)
    case 'reaction-ratio': return ratioProblem(card.stemData)
    case 'speed-distance': return speedProblem(card.stemData)
    case 'density': return densityProblem(card.stemData)
    case 'force': return forceProblem(card.stemData)
    default: return card
  }
}

export function rerollStemCard(card) {
  const problem = rerollStemExercise(card)
  if (problem === card) return card
  const updated = { ...card, ...problem }
  if (card.type === 'written') {
    updated.question = `Show how to solve this new ${card.topic || 'study'} problem: ${problem.question}`
    updated.rubricAnswer = problem.answer
    updated.keyConcepts = [problem.answer.split('.')[0], ...Object.entries(problem.stemData || {}).map(([key, value]) => `${key} ${value}`)]
  }
  if (card.type === 'concept') {
    updated.title = `${card.topic || 'Study'}: ${problem.stemKind.replaceAll('-', ' ')} strategy`
    updated.bullets = stemConceptBullets(problem)
  }
  return updated
}

export function generateDeckFromNotes(notes, subjectName, unit = 'General Review', selectedTypes = ['flashcard', 'quiz', 'written', 'concept'], existingCards = []) {
  const enabled = new Set(selectedTypes)
  const facts = splitUniqueFacts(notes)
  if (!facts.length) return []
  const context = `${subjectName} ${unit}\n${notes}`
  const stem = generateStemProblem(context)
  const stemSource = facts.find(fact => /pythagor|right triangle|triangle congruen|congruent triangle|45\s*[-–]\s*45|30\s*[-–]\s*60|circumference|circle equation|area of (?:a |the )?circle|linear equation|quadratic equation|algebra equation|solve.{0,40}\bx\b|density formula|mass\s*\/\s*volume|mass\s*÷\s*volume|force formula|f\s*=\s*m\s*a|newton.?s second law|mole ratio|stoichiometr|balanced chemical equation|reactant ratio|speed formula|distance formula|velocity formula|chemical equation|molecular equation/i.test(fact) || /[a-z0-9]+\s*\+\s*[a-z0-9]+.*(?:->|→|⇌)/i.test(fact))
  const ordinaryFacts = facts.filter(fact => fact !== stemSource)
  const parsed = ordinaryFacts.map(fact => ({ fact, ...factCardCopy(fact, unit) }))
  const oldAnswers = existingCards.map(card => card.answer || card.rubricAnswer || card.bullets?.join(' ')).filter(Boolean)
  const now = Date.now()
  const seed = Math.random().toString(36).slice(2, 8)
  let serial = 0
  const newId = type => `generated-${type}-${now}-${seed}-${serial++}`
  const cards = []
  const difficulties = ['Easy', 'Medium', 'Hard']
  const xpFor = difficulty => difficulty === 'Easy' ? 10 : difficulty === 'Medium' ? 20 : 35
  const appendStem = type => {
    if (!stem) return
    const difficulty = 'Hard'
    if (type === 'flashcard') cards.push({ id: newId(type), type, topic: unit, difficulty, xp: xpFor(difficulty), ...stem })
    if (type === 'quiz' && stem.options) cards.push({ id: newId(type), type, topic: unit, difficulty, xp: xpFor(difficulty), ...stem })
    if (type === 'written') cards.push({ id: newId(type), type, writtenType: 'short', topic: unit, difficulty, question: `Show how to solve this new ${unit} problem: ${stem.question}`, rubricAnswer: stem.answer, keyConcepts: [stem.answer.split('.')[0], String(Object.values(stem.stemData)[0])], stemKind: stem.stemKind, stemData: stem.stemData })
    if (type === 'concept') cards.push({
      id: newId(type), type, topic: unit, difficulty, title: `${unit}: ${stem.stemKind.replaceAll('-', ' ')} strategy`,
      bullets: stemConceptBullets(stem),
      stemKind: stem.stemKind, stemData: stem.stemData,
    })
  }
  for (const type of enabled) appendStem(type)
  parsed.forEach(({ question, answer, focus }, index) => {
    const difficulty = difficulties[index % difficulties.length]
    if (enabled.has('flashcard')) cards.push({ id: newId('flashcard'), type: 'flashcard', topic: unit, difficulty, xp: xpFor(difficulty), question, answer })
    if (enabled.has('written')) {
      const writtenType = parsed.length >= 3 && index === parsed.length - 1 ? 'long' : 'short'
      cards.push({
      id: newId('written'), type: 'written', writtenType, topic: unit, difficulty,
      question: writtenType === 'long'
        ? `Long Answer / FRQ: Explain the full idea about ${focus} in ${unit}, then show how the note supports your explanation: ${question}`
        : `Explain how this fact helps answer a question about ${focus}: ${question}`,
      rubricAnswer: answer,
      keyConcepts: [focus, ...answer.toLowerCase().match(/\b[a-z][a-z0-9-]{3,}\b/g) || []].slice(0, 4),
      })
    }
    if (enabled.has('quiz')) {
      const distractors = [...parsed.filter((entry, otherIndex) => otherIndex !== index).map(entry => finishSentence(entry.answer)), ...oldAnswers]
      const choices = shuffledOptions(finishSentence(answer), distractors)
      if (choices) cards.push({
        id: newId('quiz'), type: 'quiz', topic: unit, difficulty, xp: xpFor(difficulty), visualDiagram: true,
        question: `A student is reviewing ${unit}. Which statement correctly explains ${focus}?`,
        ...choices,
      })
    }
  })
  if (enabled.has('concept')) {
    for (let index = 0; index + 2 < parsed.length; index += 3) {
      const group = parsed.slice(index, index + 3)
      cards.push({
        id: newId('concept'), type: 'concept', topic: unit, difficulty: difficulties[Math.floor(index / 3) % difficulties.length],
        title: `${unit}: Key Ideas`,
        bullets: group.map(({ answer }) => finishSentence(answer)),
      })
    }
  }
  return cards
}
