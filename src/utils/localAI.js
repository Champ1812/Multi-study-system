import { env, pipeline } from '@huggingface/transformers'

const MODEL_ID = 'Xenova/LaMini-Flan-T5-78M'
let generatorPromise
const listeners = new Set()
let status = { label: 'Ready', mode: 'Fast Mode', progress: null }

env.allowLocalModels = true
env.useBrowserCache = true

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
    .replace(/\b(congruent|congruence|equal|equals|same|identical)\b/g, ' equal ')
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
  const score = answerWords.length
    ? overlap >= 0.7 ? 100 : Math.min(99, Math.round(overlap / 0.7 * 99))
    : 0
  const missed = concepts.filter((concept) => !concept.matched).map((concept) => concept.text)
  const tip = missed.length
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
