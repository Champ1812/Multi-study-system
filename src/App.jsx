import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Award, Brain, Flame, LayoutGrid, Mic,
  Plus, Search, Send, Upload, UserRound,
  Volume2, WandSparkles, X, Zap, Share2, Settings as SettingsIcon,
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import mammoth from 'mammoth/mammoth.browser'
import Tesseract from 'tesseract.js'
import { buildCardWelcome, generateDeckFromNotes, generateLocalAnswer, gradeTeachingExplanation, gradeWrittenAnswer, rerollStemCard, scaleQuizForDifficulty, scaleWrittenForDifficulty, setAIStatusListener } from './utils/localAI'
import { setAmbientVolume as updateAmbientVolume, startAmbientNoise, stopAmbientNoise } from './utils/ambientNoise'
import { copyText, decodeSharePayload, encodeSharePayload } from './utils/share'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker
const { recognize } = Tesseract

const STORAGE_KEY = 'scrollstudy-state'
const palettes = ['#6366f1', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#f43f5e', '#06b6d4']
const DIFFICULTIES=['Very Easy','Easy','Medium','Hard','Extremely Hard']
const CARD_FILTERS=[
  ['all','🔥 All Mix',null,'border-indigo-400 text-indigo-200'],
  ['flashcard','🃏 Flashcards','flashcard','border-cyan-400 text-cyan-200'],
  ['quiz','⚡ Rapid Quiz','quiz','border-amber-400 text-amber-200'],
  ['written','✍️ Written','written','border-emerald-400 text-emerald-200'],
  ['concept','🧠 Visual Concepts','concept','border-purple-400 text-purple-200'],
]
const THEMES={
  'Electric Indigo':'#6366f1',
  'Emerald Matrix':'#10b981',
  'Cyber Rose':'#f43f5e',
  'Solar Gold':'#f59e0b',
}
const BACKDROPS={
  'Obsidian Charcoal':{page:'#09090b',surface:'#18181b',border:'#27272a'},
  'Midnight Navy':{page:'#070b18',surface:'#111827',border:'#293449'},
  'Deep Emerald':{page:'#06120f',surface:'#10221d',border:'#1e3b31'},
  'Royal Amethyst':{page:'#100b1b',surface:'#20172f',border:'#39294f'},
  'Warm Espresso':{page:'#160f0b',surface:'#261b14',border:'#463124'},
}
const AMBIENT_MODES=[
  ['off','Off'],
  ['pink','Pink Noise (Soft Rain)'],
  ['brown','Brown Noise (Deep Focus)'],
  ['white','White Noise'],
]

function makeDeck(prefix, topic, facts) {
  return [
    ...facts.slice(0, 3).map((fact, i) => ({ id: `${prefix}-f${i}`, type: 'flashcard', topic, question: fact.q, answer: fact.a })),
    ...facts.slice(3, 6).map((fact, i) => ({
      id: `${prefix}-q${i}`, type: 'quiz', topic,
      question: fact.q, options: fact.options, correct: fact.correct ?? 0,
    })),
    ...facts.slice(6, 8).map((fact, i) => ({ id: `${prefix}-c${i}`, type: 'concept', topic: fact.topic || topic, title: fact.title, bullets: fact.bullets })),
  ]
}

function deckData() {
  const data = [
    ['geometry', 'Honors Geometry', [
      { q: 'What does the Triangle Sum Theorem state?', a: 'A triangle’s interior angles add to 180°.' },
      { q: 'How are a circle’s radius and diameter related?', a: 'The diameter is twice the radius.' },
      { q: 'What makes polygons similar?', a: 'Corresponding angles are congruent and corresponding sides are proportional.' },
      { q: 'Two complementary angles add to...', options: ['90°', '180°', '270°', '360°'], correct: 0 },
      { q: 'In a 3-4-5 triangle, 5 is the...', options: ['leg', 'altitude', 'hypotenuse', 'median'], correct: 2 },
      { q: 'Triangle base 8, height 5: area?', options: ['20', '40', '13', '80'], correct: 0 },
      { title: 'Triangle congruence shortcuts', bullets: ['SSS: three corresponding sides match.', 'SAS: two sides and the included angle match.', 'ASA and AAS compare angles and a side.'] },
      { title: 'Lines on the coordinate plane', bullets: ['Slope is vertical change over horizontal change.', 'Parallel lines have equal slopes.', 'Perpendicular slopes are negative reciprocals.'] },
    ]],
    ['algebra2', 'Honors Algebra 2', [
      { q: 'What is a function’s domain?', a: 'The set of input values for which the function is defined.' },
      { q: 'What does a quadratic discriminant tell you?', a: 'The number and type of roots.' },
      { q: 'What is the inverse operation of exponentiation?', a: 'A logarithm.' },
      { q: 'A discriminant of 0 means...', options: ['No real roots', 'One repeated real root', 'Two real roots', 'No solution'], correct: 1 },
      { q: '2³ × 2² equals...', options: ['2⁵', '2⁶', '4⁵', '8²'], correct: 0 },
      { q: 'log₂(8) equals...', options: ['2', '3', '4', '8'], correct: 1 },
      { title: 'Function transformations', bullets: ['Outside shifts move the graph vertically.', 'Inside shifts move it horizontally.', 'Negative signs can reflect graphs.'] },
      { title: 'Zeros and factors', bullets: ['A zero makes a polynomial equal to zero.', 'Real zeros correspond to factors.', 'Degree helps predict end behavior.'] },
    ]],
    ['chem-earth', 'Honors Integrated Chemistry and Earth Science', [
      { q: 'Which particles are in an atom’s nucleus?', a: 'Protons and neutrons.' },
      { q: 'What creates new oceanic crust?', a: 'Seafloor spreading at divergent boundaries.' },
      { q: 'State conservation of mass.', a: 'Matter is not created or destroyed in a chemical reaction.' },
      { q: 'Which bond shares electrons?', options: ['Ionic', 'Covalent', 'Metallic', 'Hydrogen'], correct: 1 },
      { q: 'Which boundary creates mountains or trenches?', options: ['Divergent', 'Convergent', 'Transform', 'Uniform'], correct: 1 },
      { q: 'A pH below 7 is...', options: ['basic', 'acidic', 'neutral', 'radioactive'], correct: 1 },
      { title: 'Signs of chemical reactions', bullets: ['Gas production or unexpected bubbling.', 'Unexpected color or temperature change.', 'Formation of a solid precipitate.'] },
      { title: 'The rock cycle', bullets: ['Weathering breaks rock into sediment.', 'Heat and pressure form metamorphic rock.', 'Cooling magma produces igneous rock.'] },
    ]],
    ['world-history', 'Honors World History', [
      { q: 'What is a primary source?', a: 'Evidence created by someone with direct experience or at the time of an event.' },
      { q: 'What major shift began in the Industrial Revolution?', a: 'Production shifted toward mechanized factories.' },
      { q: 'What was the main Cold War rivalry?', a: 'The United States and Soviet Union.' },
      { q: 'Which event began the Protestant Reformation?', options: ['Magna Carta', 'Luther’s 95 Theses', 'The Black Death', 'Meiji Restoration'], correct: 1 },
      { q: 'The Enlightenment emphasized...', options: ['Reason and individual rights', 'Divine rule only', 'Isolation', 'Feudal loyalty'], correct: 0 },
      { q: 'Mercantilism valued...', options: ['Unlimited resources', 'Gold and silver', 'Land area', 'Population only'], correct: 1 },
      { title: 'Analyze a historical source', bullets: ['Identify the source, author, and audience.', 'Consider purpose and historical context.', 'Corroborate claims with additional evidence.'] },
      { title: 'Global exchange networks', bullets: ['Goods moved through trade routes and empires.', 'Ideas spread through migration and communication.', 'Disease and conflict traveled along those networks.'] },
    ]],
    ['english', 'Honors English', [
      { q: 'What is a motif?', a: 'A recurring image, phrase, or idea that supports a theme.' },
      { q: 'What is a claim?', a: 'A debatable statement an author intends to support.' },
      { q: 'What does third-person omniscient know?', a: 'The thoughts and feelings of multiple characters.' },
      { q: 'Appealing to credibility is...', options: ['Ethos', 'Pathos', 'Logos', 'Kairos'], correct: 0 },
      { q: 'A comparison using like or as is a...', options: ['Metaphor', 'Simile', 'Hyperbole', 'Allusion'], correct: 1 },
      { q: 'Pattern of stressed syllables is...', options: ['Meter', 'Rhyme', 'Syntax', 'Tone'], correct: 0 },
      { title: 'Build literary analysis', bullets: ['Make a defensible claim.', 'Use precise quotations as evidence.', 'Explain how evidence proves the claim.'] },
      { title: 'Revise for clarity', bullets: ['Lead with the main idea.', 'Cut vague language and repetition.', 'Give every paragraph one purpose.'] },
    ]],
    ['spanish3', 'Honors Spanish 3', [
      { q: 'Preterite versus imperfect?', a: 'Preterite is completed action; imperfect is ongoing, habitual, or background action.' },
      { q: 'What does “la convivencia” mean?', a: 'Living together or harmonious coexistence.' },
      { q: 'When is subjunctive often used?', a: 'Wishes, doubts, emotions, recommendations, or uncertain situations.' },
      { q: '“A menudo” means...', options: ['Rarely', 'Often', 'Never', 'Yesterday'], correct: 1 },
      { q: 'Which expresses a wish?', options: ['Es posible...', 'Espero que...', 'Sé que...', 'Voy a...'], correct: 1 },
      { q: '“Every summer we visited” best uses...', options: ['Preterite', 'Imperfect', 'Future', 'Subjunctive'], correct: 1 },
      { title: 'Keep conversation moving', bullets: ['Ask an open-ended follow-up question.', 'Use “¿Qué opinas?”', 'Add detail and request the other view.'] },
      { title: 'Spot subjunctive triggers', bullets: ['Wishes and emotions can trigger subjunctive.', 'Requests and doubt are common triggers.', 'Context determines some constructions.'] },
    ]],
    ['ap-csp', 'AP Computer Science Principles', [
      { q: 'What is an algorithm?', a: 'A finite sequence of precise steps that solves a problem or performs a task.' },
      { q: 'What is metadata?', a: 'Data that describes other data.' },
      { q: 'What does an IP address identify?', a: 'A device or interface on a network.' },
      { q: 'NOT (A AND B) is true when...', options: ['A and B are true', 'A or B is false', 'Only A is true', 'Only B is true'], correct: 1 },
      { q: 'Which protocol routes packets?', options: ['HTTP', 'IP', 'HTML', 'CSS'], correct: 1 },
      { q: 'What is phishing?', options: ['Disk encryption', 'An impersonation attack', 'Image compression', 'Code debugging'], correct: 1 },
      { title: 'Abstraction reduces complexity', bullets: ['Hide implementation behind a simpler interface.', 'Procedures group repeated operations.', 'Layers interact without exposing every detail.'] },
      { title: 'Analyze computing impacts', bullets: ['Consider beneficial and harmful effects.', 'Identify affected groups and stakeholders.', 'Evaluate privacy, access, equity, and security.'] },
    ]],
  ]
  return data.map(([id, name, facts], i) => ({ id, name, accent: palettes[i], cards: makeDeck(id, name, facts) }))
}

const SUBJECTS = deckData()
function migrateSubjects(subjects) {
  if (!Array.isArray(subjects)) return SUBJECTS
  return subjects.map(subject => ({
    ...subject,
    cards: Array.isArray(subject.cards)
      ? subject.cards.map(card => ({ ...card, topic: typeof card.topic === 'string' && card.topic.trim() ? card.topic : 'General Review' }))
      : [],
  }))
}
const defaultActivity = [0, 0, 0, 0, 0, 0, 0]
function freshStats() {
  return {activity:[...defaultActivity],activityDates:recentDayKeys(),bestCombo:0,generatedDecks:0,completedCount:0}
}
function recentDayKeys(days=7) {
  return Array.from({length:days},(_,i)=>{
    const date=new Date()
    date.setHours(12,0,0,0)
    date.setDate(date.getDate()-(days-1)+i)
    return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`
  })
}
function addXpActivity(stats,amount,activityDates=recentDayKeys()) {
  const previousDates=stats.activityDates||activityDates
  const previousValues=stats.activity||defaultActivity
  const valuesByDate=new Map(previousDates.map((date,index)=>[date,previousValues[index]||0]))
  const activity=activityDates.map(date=>valuesByDate.get(date)||0)
  activity[6]+=amount
  const xpHistory={...(stats.xpHistory||Object.fromEntries(previousDates.map((date,index)=>[date,previousValues[index]||0])))}
  const today=activityDates[6]
  xpHistory[today]=(xpHistory[today]||0)+amount
  const retainedDays=new Set(recentDayKeys(30))
  Object.keys(xpHistory).forEach(date=>{if(!retainedDays.has(date))delete xpHistory[date]})
  return {...stats,activity,activityDates,xpHistory}
}
function weekdayLabel(key) {
  const [year,month,day]=key.split('-').map(Number)
  return new Date(year,month-1,day,12).toLocaleDateString('en-US',{weekday:'short'})
}
function daysUntil(dateValue) {
  if(!dateValue)return null
  const today=new Date()
  today.setHours(0,0,0,0)
  const target=new Date(`${dateValue}T00:00:00`)
  return Number.isNaN(target.getTime())?null:Math.ceil((target-today)/86400000)
}
function loadState() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) } catch { return null }
}

function AIStatusPill({ status }) {
  const text = status.progress != null && status.label !== 'Ready'
    ? `${status.label} ${Math.round(status.progress)}%`
    : status.label === 'Ready' ? `Ready · ${status.mode || 'Fast Mode'}` : status.label
  return <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[9px] font-bold text-zinc-300">{text}</span>
}

function playTone(type, muted) {
  if (muted) return
  const AudioContext = window.AudioContext || window.webkitAudioContext
  if (!AudioContext) return
  const ctx = new AudioContext()
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.connect(gain); gain.connect(ctx.destination)
  osc.type = type === 'wrong' ? 'triangle' : 'sine'
  osc.frequency.value = type === 'right' ? 660 : type === 'flip' ? 280 : 120
  gain.gain.setValueAtTime(type === 'wrong' ? .07 : .05, ctx.currentTime)
  gain.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + (type === 'right' ? .18 : .12))
  osc.start(); osc.stop(ctx.currentTime + (type === 'right' ? .18 : .12))
}

function Header({ subjects, activeId, setActiveId, xp, streak, muted, setMuted, manage, difficulty, setDifficulty, onTest, onBlitz, onShare, onReset, tab, filter, setFilter, topicFilter, setTopicFilter, topics, dailyXp, dailyGoal, theme, setTheme, unlockedThemes, backdrop, setBackdrop, ambientMode, onAmbientChange, ambientVolume, onAmbientVolumeChange, audioError, onVersion, onCreateSync, onImportSync }) {
  const [settingsOpen,setSettingsOpen]=useState(false)
  const [resetMode,setResetMode]=useState('progress')
  const [resetArmed,setResetArmed]=useState(false)
  const [syncOpen,setSyncOpen]=useState(false)
  const [syncCode,setSyncCode]=useState('')
  const [syncInput,setSyncInput]=useState('')
  const [syncFeedback,setSyncFeedback]=useState('')
  const settingsRef=useRef(null)
  const progress=xp%100
  const backdropColors=BACKDROPS[backdrop]||BACKDROPS['Obsidian Charcoal']

  useEffect(()=>{
    if(!settingsOpen)return
    const handlePointerDown=event=>{if(!settingsRef.current?.contains(event.target)){setSettingsOpen(false);setResetArmed(false)}}
    const handleKeyDown=event=>{if(event.key==='Escape'){setSettingsOpen(false);setResetArmed(false)}}
    document.addEventListener('pointerdown',handlePointerDown)
    window.addEventListener('keydown',handleKeyDown)
    return()=>{document.removeEventListener('pointerdown',handlePointerDown);window.removeEventListener('keydown',handleKeyDown)}
  },[settingsOpen])

  const chooseResetMode=mode=>{setResetMode(mode);setResetArmed(false)}
  const confirmReset=()=>{
    if(!resetArmed){setResetArmed(true);return}
    onReset(resetMode==='wipe')
    setResetArmed(false)
    setSettingsOpen(false)
  }
  const copySyncCode=async()=>{
    try {
      const code=await onCreateSync()
      setSyncCode(code)
      await copyText(code)
      setSyncFeedback('Sync code copied. Paste it on your other device.')
    } catch(error) {
      setSyncFeedback(error instanceof Error?error.message:'Could not create or copy the sync code.')
    }
  }
  const importSyncCode=async()=>{
    try {
      await onImportSync(syncInput.trim())
      setSyncFeedback('Sync complete. Your study data is now on this device.')
      setSyncInput('')
    } catch(error) {
      setSyncFeedback(error instanceof Error?error.message:'That sync code could not be imported.')
    }
  }

  return (
    <header style={{backgroundColor:`${backdropColors.page}e8`,borderColor:backdropColors.border}} className="sticky top-0 z-40 w-full overflow-x-clip border-b backdrop-blur-md">
      <div className="relative mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3.5 sm:px-6">
        <div className="flex min-w-0 flex-[1_1_100%] flex-wrap items-center gap-2 sm:flex-[1_1_44%]">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-400 to-fuchsia-500 shadow-[0_0_20px_rgba(99,102,241,.3)]"><LayoutGrid size={20}/></div>
          <b className="bg-gradient-to-r from-indigo-300 to-fuchsia-300 bg-clip-text text-xl font-extrabold text-transparent">ScrollStudy</b><button type="button" onClick={onVersion} className="rounded-full border border-indigo-400/40 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-black text-indigo-200">v2.0</button>
          <select aria-label="Active subject" value={subjects.some(subject=>subject.id===activeId)?activeId:''} disabled={!subjects.length} onChange={e=>setActiveId(e.target.value)} className="h-11 min-w-0 max-w-[min(48vw,260px)] rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm font-semibold disabled:text-zinc-500 sm:px-4 sm:text-base">
            {!subjects.length&&<option value="">No subjects</option>}
            {subjects.map(subject=><option key={subject.id} value={subject.id}>{subject.name}</option>)}
          </select>
          <button onClick={manage} aria-label="Manage subjects" className="flex h-10 shrink-0 items-center gap-1 rounded-xl border border-zinc-600 bg-zinc-800/70 px-3 text-sm font-bold text-zinc-100 transition hover:border-indigo-400 hover:bg-zinc-800">+ <span>Manage</span></button>
        </div>

        <div className="flex min-w-[165px] flex-[1_1_40%] items-center gap-3 sm:flex-[1_1_20%]">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap justify-between gap-x-2 text-xs font-extrabold sm:text-sm"><span>LV {Math.floor(xp/100)+1} ({progress}/100 XP)</span><span className="text-amber-300">Daily: {Math.min(dailyXp,dailyGoal)}/{dailyGoal}</span></div>
            <div className="mt-1.5 h-3 overflow-hidden rounded-full bg-zinc-800 shadow-inner"><div className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-violet-400 to-amber-300 shadow-[0_0_12px_rgba(99,102,241,.55)] transition-all duration-700" style={{width:`${progress}%`}}/></div>
          </div>
        </div>

        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2 sm:gap-2.5">
          <span className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-rose-400/30 bg-rose-500/10 px-3.5 py-1.5 text-sm font-bold text-rose-300 sm:text-base"><Flame size={17} fill="currentColor"/>{streak}d Streak</span>
          <span className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-400/30 bg-amber-400/10 px-3.5 py-1.5 text-sm font-bold text-amber-300 sm:text-base"><Zap size={16} fill="currentColor"/>{xp} XP</span>
          <div ref={settingsRef} className="relative flex items-center gap-1.5">
            {ambientMode!=='off'&&<button type="button" onClick={()=>onAmbientChange('off')} aria-label="Pause focus noise" title="Pause focus noise" className="grid h-9 w-9 place-items-center rounded-xl border border-indigo-400/40 bg-indigo-500/15 text-base text-indigo-200 transition hover:bg-indigo-500/25">🎧</button>}
            <button type="button" aria-expanded={settingsOpen} aria-haspopup="dialog" onClick={()=>{if(settingsOpen)setResetArmed(false);setSettingsOpen(value=>!value)}} className="flex h-10 items-center gap-2 rounded-xl border border-indigo-400/50 bg-gradient-to-r from-indigo-500/25 to-violet-500/20 px-3 text-sm font-extrabold text-indigo-100 shadow-[0_0_18px_rgba(99,102,241,.16)] transition hover:border-indigo-300 hover:-translate-y-0.5 sm:px-4 sm:text-base"><SettingsIcon size={18}/><span>Settings</span></button>
            {settingsOpen&&<section role="dialog" aria-label="Studio Settings" className="absolute right-0 top-[calc(100%+0.75rem)] z-50 max-h-[min(75vh,40rem)] w-[min(90vw,25rem)] overflow-y-auto rounded-2xl border border-zinc-700 bg-zinc-950/95 p-4 shadow-[0_20px_70px_rgba(0,0,0,.7)] backdrop-blur-xl sm:p-5">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3"><div><h2 className="text-base font-extrabold">⚙️ Studio Settings</h2><p className="mt-0.5 text-xs text-zinc-500">Personalize your study space</p></div><button type="button" onClick={()=>{setSettingsOpen(false);setResetArmed(false)}} aria-label="Close settings" className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-white"><X size={18}/></button></div>
              <div className="mt-4 space-y-4">
                <label className="block text-xs font-bold text-zinc-400">🌌 Background Atmosphere<select aria-label="Background Atmosphere" value={backdrop} onChange={event=>setBackdrop(event.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-100">{Object.keys(BACKDROPS).map(name=><option key={name}>{name}</option>)}</select></label>
                <label className="block text-xs font-bold text-zinc-400">🎨 Accent Theme<select aria-label="Accent Theme" value={theme} onChange={event=>setTheme(event.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-100">{Object.keys(THEMES).map(name=><option key={name} value={name} disabled={!unlockedThemes.includes(name)}>{name}{unlockedThemes.includes(name)?'':' 🔒'}</option>)}</select></label>
                <div><label htmlFor="focus-ambient" className="block text-xs font-bold text-zinc-400">🎧 Focus Ambient Noise</label><select id="focus-ambient" aria-label="Focus Ambient Noise" value={ambientMode} onChange={event=>onAmbientChange(event.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-100">{AMBIENT_MODES.map(([value,label])=><option key={value} value={value}>{value==='pink'?'Pink Noise':value==='brown'?'Brown Noise':label}</option>)}</select><div className="mt-2 flex items-center gap-3"><span className="text-xs text-zinc-500">Volume</span><input aria-label="Ambient audio volume" type="range" min="0" max="1" step="0.01" value={ambientVolume} onChange={event=>onAmbientVolumeChange(Number(event.target.value))} className="min-w-0 flex-1 accent-indigo-400"/><span className="w-9 text-right text-xs tabular-nums text-zinc-400">{Math.round(ambientVolume*100)}%</span></div></div>
                <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/70 p-3"><div><p className="text-sm font-bold text-zinc-200">🔊 Game Sound Effects</p><p className="mt-0.5 text-xs text-zinc-500">{muted?'Off':'On'}</p></div><button type="button" role="switch" aria-checked={!muted} aria-label="Game Sound Effects" onClick={()=>setMuted(value=>!value)} className={`relative h-7 w-12 rounded-full transition ${muted?'bg-zinc-700':'bg-emerald-500'}`}><span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${muted?'left-1':'left-6'}`}/></button></div>
                <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-3">
                  <p className="text-sm font-bold text-cyan-100">📱 Sync Between Devices</p>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-400">Transfer your subjects, decks, XP, streaks, and achievements with a private code.</p>
                  <div className="mt-3 grid grid-cols-2 gap-2"><button type="button" onClick={copySyncCode} className="min-h-9 rounded-lg border border-cyan-400/40 px-2 text-xs font-bold text-cyan-200">Copy Sync Code</button><button type="button" onClick={()=>{setSyncOpen(value=>!value);setSyncFeedback('')}} className="min-h-9 rounded-lg border border-zinc-700 px-2 text-xs font-bold text-zinc-200">{syncOpen?'Cancel Import':'Import Sync Code'}</button></div>
                  {syncCode&&<textarea readOnly aria-label="Generated sync code" value={syncCode} className="mt-2 h-16 w-full resize-y rounded-lg border border-zinc-800 bg-zinc-950 p-2 text-[10px] text-zinc-400"/>}
                  {syncOpen&&<><textarea aria-label="Sync code to import" value={syncInput} onChange={event=>setSyncInput(event.target.value)} placeholder="Paste sync code from your other device…" className="mt-2 h-20 w-full resize-y rounded-lg border border-zinc-800 bg-zinc-950 p-2 text-xs text-zinc-100"/><button type="button" onClick={importSyncCode} disabled={!syncInput.trim()} className="mt-2 min-h-9 w-full rounded-lg bg-cyan-600 text-xs font-bold text-white disabled:opacity-40">Import Sync Code</button></>}
                  {syncFeedback&&<p role="status" className="mt-2 break-words text-xs text-cyan-200">{syncFeedback}</p>}
                </div>
              </div>
              <div className="mt-5 border-t border-rose-500/25 pt-4">
                <p className="text-xs font-black uppercase tracking-widest text-rose-300">Danger Zone</p>
                <div role="radiogroup" aria-label="Reset mode" className="mt-2 space-y-2">
                  <button type="button" role="radio" aria-checked={resetMode==='progress'} onClick={()=>chooseResetMode('progress')} className={`w-full rounded-xl border p-3 text-left ${resetMode==='progress'?'border-rose-400/70 bg-rose-500/10':'border-zinc-800 bg-zinc-900/60'}`}><span className="block text-sm font-bold text-zinc-100">Reset XP & Streaks Only</span><span className="mt-0.5 block text-xs text-zinc-500">Keep subjects and cards; clear study progress and achievement rewards.</span></button>
                  <button type="button" role="radio" aria-checked={resetMode==='wipe'} onClick={()=>chooseResetMode('wipe')} className={`w-full rounded-xl border p-3 text-left ${resetMode==='wipe'?'border-rose-400/70 bg-rose-500/10':'border-zinc-800 bg-zinc-900/60'}`}><span className="block text-sm font-bold text-zinc-100">Full Wipe (New School Year)</span><span className="mt-0.5 block text-xs text-zinc-500">Delete every subject and card, then clear XP, streaks, and achievements.</span></button>
                </div>
                <button type="button" onClick={confirmReset} className="mt-3 min-h-11 w-full rounded-xl border border-rose-400/50 bg-gradient-to-r from-rose-600/90 to-rose-500/80 px-3 py-2 text-sm font-extrabold text-white shadow-[0_0_20px_rgba(244,63,94,.2)] transition hover:from-rose-500 hover:to-rose-400">{resetArmed?'Are you sure? Click again to confirm':'Reset XP & Decks'}</button>
                {resetArmed&&<p role="status" className="mt-2 text-center text-xs font-semibold text-rose-300">Selected reset: {resetMode==='wipe'?'Full Wipe':'XP & Streaks Only'}. Click the button again to continue.</p>}
              </div>
            </section>}
          </div>
        </div>
      </div>
      {audioError&&<p role="status" className="mx-auto max-w-6xl px-4 pb-2 text-xs text-rose-300 sm:px-6">{audioError}</p>}
      {tab==='feed'&&<div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 pb-3 sm:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 whitespace-nowrap rounded-xl border border-zinc-700 bg-zinc-900/90 px-3 py-1.5 text-xs font-bold text-zinc-400 sm:px-4 sm:py-2 sm:text-sm">Difficulty<select aria-label="Difficulty" value={difficulty} onChange={event=>setDifficulty(event.target.value)} className="max-w-[min(55vw,13rem)] bg-transparent text-sm font-semibold text-zinc-100 outline-none sm:text-base">{DIFFICULTIES.map(level=><option key={level}>{level}</option>)}</select></label>
          <label className="flex items-center gap-2 whitespace-nowrap rounded-xl border border-zinc-700 bg-zinc-900/90 px-3 py-1.5 text-xs font-bold text-zinc-400 sm:px-4 sm:py-2 sm:text-sm">Mode<select aria-label="Feed mode" value={filter} onChange={event=>setFilter(event.target.value)} className="max-w-[min(55vw,13rem)] bg-transparent text-sm font-semibold text-zinc-100 outline-none sm:text-base">{CARD_FILTERS.map(([id,label,type])=>{const count=subjects.find(subject=>subject.id===activeId)?.cards.filter(card=>!type||card.type===type).length||0;return <option key={id} value={id}>{label} ({count})</option>})}</select></label>
          <label className="flex items-center gap-2 whitespace-nowrap rounded-xl border border-zinc-700 bg-zinc-900/90 px-3 py-1.5 text-xs font-bold text-zinc-400 sm:px-4 sm:py-2 sm:text-sm">Topic<select aria-label="Topic filter" value={topicFilter} onChange={event=>setTopicFilter(event.target.value)} className="max-w-[min(45vw,12rem)] bg-transparent text-sm font-semibold text-zinc-100 outline-none sm:text-base"><option value="all">All Topics</option>{topics.map(topic=><option key={topic} value={topic}>{topic}</option>)}</select></label>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button onClick={onTest} disabled={!subjects.length} className="min-h-10 rounded-xl bg-gradient-to-r from-amber-300 to-orange-400 px-3 py-2 text-xs font-black text-zinc-950 shadow-[0_0_20px_rgba(245,158,11,.28)] transition hover:-translate-y-0.5 hover:shadow-[0_0_26px_rgba(245,158,11,.4)] disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm">⚔️ Test Mode</button>
          <button onClick={onBlitz} disabled={!subjects.length} className="min-h-10 rounded-xl bg-gradient-to-r from-rose-600 to-pink-500 px-3 py-2 text-xs font-black text-white shadow-[0_0_20px_rgba(244,63,94,.24)] transition hover:-translate-y-0.5 hover:shadow-[0_0_26px_rgba(244,63,94,.38)] disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm">⚡ 2-Min Blitz</button>
          <button onClick={onShare} disabled={!subjects.length} className="flex min-h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 px-3 py-2 text-xs font-black text-white shadow-[0_0_20px_rgba(16,185,129,.2)] transition hover:-translate-y-0.5 hover:shadow-[0_0_26px_rgba(16,185,129,.35)] disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"><Share2 size={15}/>Share Deck</button>
        </div>
      </div>}
    </header>
  )
}

function ChestCelebration({unlocked,theme,onTheme,onClose}) {
  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-5 backdrop-blur-sm"><section className="w-full max-w-md rounded-[28px] border border-amber-400/50 bg-zinc-950 p-6 text-center shadow-[0_0_60px_rgba(245,158,11,.2)]"><div className="text-5xl">🧰</div><p className="mt-3 text-xs font-black uppercase tracking-widest text-amber-400">Milestone unlocked</p><h2 className="mt-2 text-2xl font-black">Streak Chest!</h2><p className="mt-2 text-emerald-300">+50 bonus XP · New theme unlocked</p><p className="mt-5 text-left text-xs font-bold uppercase tracking-wider text-zinc-500">Choose your accent</p><div className="mt-2 grid grid-cols-2 gap-2">{unlocked.map(name=><button key={name} onClick={()=>onTheme(name)} className={`rounded-xl border p-3 text-sm font-bold ${theme===name?'border-white':'border-zinc-800'}`}><span className="mr-2 inline-block h-3 w-3 rounded-full" style={{background:THEMES[name]}}/>{name}</button>)}</div><button onClick={onClose} className="mt-5 h-11 w-full rounded-xl bg-amber-400 font-black text-zinc-950">Open chest</button></section></div>
}

function ShareDeckModal({subject,url,loading=false,error='',onClose}) {
  const [copied,setCopied]=useState(false)
  const [copyError,setCopyError]=useState('')
  const qrCanRender=url.length<=2900
  const copy=async()=>{
    try {
      await copyText(url)
      setCopied(true)
      setCopyError('')
      setTimeout(()=>setCopied(false),1800)
    } catch (reason) {
      setCopyError(reason instanceof Error?reason.message:'Clipboard access is unavailable.')
    }
  }
  return <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={onClose}><section role="dialog" aria-modal="true" aria-label="Share Deck" onClick={event=>event.stopPropagation()} className="w-full max-w-lg rounded-[28px] border border-emerald-400/25 bg-zinc-950 p-5 shadow-[0_20px_80px_rgba(0,0,0,.7)] sm:p-7">
    <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-widest text-emerald-300">Share deck</p><h2 className="mt-1 text-xl font-extrabold">{subject.name}</h2><p className="mt-1 text-sm text-zinc-400">Scan the QR code or copy the UTF-8 safe deck link.</p></div><button onClick={onClose} aria-label="Close share modal" className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800"><X size={20}/></button></div>
    <div className="mx-auto mt-5 flex min-h-[248px] w-fit items-center justify-center rounded-2xl bg-white p-3">{url&&qrCanRender?<QRCodeSVG value={url} size={224} level="L" marginSize={2} title={`${subject.name} share QR code`}/>:<p className="max-w-64 px-8 text-center text-sm font-bold text-zinc-700">{loading?'Preparing your share link…':error?error:url?'This deck link is too large for one QR code. Copy the full link below.':'Share link is unavailable.'}</p>}</div>
    {copyError&&<p role="alert" className="mt-2 text-xs text-rose-300">{copyError}</p>}
    <label htmlFor="share-deck-url" className="mt-5 block text-xs font-bold text-zinc-400">Shareable URL</label><textarea id="share-deck-url" readOnly value={url} onFocus={event=>event.target.select()} className="mt-1.5 h-20 w-full resize-y rounded-xl border border-zinc-700 bg-zinc-900 p-3 text-xs leading-relaxed text-zinc-200"/>
    <button onClick={copy} disabled={!url} className={`mt-3 h-12 w-full rounded-xl font-extrabold transition disabled:cursor-wait disabled:opacity-50 ${copied?'bg-emerald-500 text-zinc-950':'bg-gradient-to-r from-emerald-600 to-teal-500 text-white hover:-translate-y-0.5'}`}>{copied?'✅ Copied!':loading?'Preparing Link…':'1-click Copy Link'}</button>
  </section></div>
}

function WhatsNewModal({onClose}) {
  return <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={onClose}><section role="dialog" aria-modal="true" aria-label="What's New in v2.0" onClick={event=>event.stopPropagation()} className="w-full max-w-xl rounded-[28px] border border-indigo-400/30 bg-zinc-950 p-6 shadow-2xl sm:p-8">
    <div className="flex items-start justify-between gap-3"><div><span className="rounded-full bg-indigo-500/15 px-3 py-1 text-xs font-black text-indigo-200">SCROLLSTUDY V2.0</span><h2 className="mt-3 text-2xl font-black">Study smarter, everywhere.</h2></div><button onClick={onClose} aria-label="Close What's New" className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800"><X/></button></div>
    <ul className="mt-5 space-y-3 text-sm leading-relaxed text-zinc-300"><li>🧠 Rich visual diagrams and confidence-based flashcard reviews.</li><li>📱 Share decks with QR links or transfer progress with sync codes.</li><li>⚔️ Choose difficulty and topic before a Test Mode or Blitz run.</li><li>📚 Organize decks into units and track mastery toward exam dates.</li><li>✨ A smarter local written-response grader with meaning and logic checks.</li></ul>
    <button onClick={onClose} className="mt-6 h-12 w-full rounded-xl bg-indigo-500 font-extrabold text-white">Let’s study</button>
  </section></div>
}

function Flashcard({ card, subjectName, onXp, onRate, onReroll, muted, redemption=false, onComplete, fever=false }) {
  const [flipped,setFlipped]=useState(false)
  const [rating,setRating]=useState(null)
  const articleRef=useRef(null)
  const ratingOptions=[
    ['1','Not at all','border-rose-500 bg-rose-500/15 text-rose-200'],
    ['2','Barely','border-orange-500 bg-orange-500/15 text-orange-200'],
    ['3','Getting there','border-amber-400 bg-amber-400/15 text-amber-100'],
    ['4','Confident','border-cyan-400 bg-cyan-400/15 text-cyan-100'],
    ['5','100% Mastered','border-emerald-400 bg-emerald-400/15 text-emerald-100'],
  ]
  const rate=useCallback(value=>{
    if(rating!==null)return
    setRating(value)
    onRate?.(card,value)
    const points=[0,5,8,12,18,25][value]
    onXp(points*(redemption?2:1)*(fever?2:1))
    onComplete?.()
  },[rating,onRate,card,onXp,redemption,fever,onComplete])
  useEffect(()=>{
    const handleKeyDown=event=>{
      if(!flipped||rating!==null||!/^[1-5]$/.test(event.key))return
      const bounds=articleRef.current?.getBoundingClientRect()
      if(!bounds||bounds.bottom<=0||bounds.top>=window.innerHeight)return
      event.preventDefault()
      rate(Number(event.key))
    }
    window.addEventListener('keydown',handleKeyDown)
    return()=>window.removeEventListener('keydown',handleKeyDown)
  },[flipped,rating,rate])
  return <article ref={articleRef} className="feed-snap-card h-full snap-start px-1 py-3 md:px-8">
    <div className="mb-2 flex items-center gap-2"><span className="rounded-full bg-cyan-500/15 px-2 py-1 text-[10px] font-bold uppercase tracking-widest text-cyan-300">🃏 Flip card</span><span className="min-w-0 truncate text-xs text-zinc-500">{card.topic}</span>{card.stemKind&&<button type="button" onClick={()=>onReroll?.(card)} className="ml-auto rounded-lg border border-cyan-400/30 px-2 py-1 text-[10px] font-bold text-cyan-200">🔄 New Numbers</button>}{redemption&&<span className="rounded-full border border-orange-400/50 bg-orange-400/10 px-2 py-1 text-[10px] font-black text-orange-300">🔥 Redemption</span>}</div>
    {card.stemKind&&<VisualDiagram topic={`${subjectName||''} ${card.topic}`} title={card.question} cardId={card.id} stemData={card.stemData} stemKind={card.stemKind}/>}
    <button onClick={() => {setFlipped(!flipped);playTone('flip',muted)}} className={`relative ${card.stemKind?'h-[calc(100%-195px)]':'h-[calc(100%-130px)]'} w-full [perspective:1000px]`} aria-label="Flip flashcard">
      <div className={`absolute inset-0 transition-transform duration-500 [transform-style:preserve-3d] ${flipped?'[transform:rotateY(180deg)]':''}`}>
        <CardFace label="Question" text={card.question} />
        <CardFace label="Answer" text={card.answer} back/>
      </div>
    </button>
    {!flipped?<p className="mt-3 text-center text-sm font-bold text-zinc-500">Flip to rate your confidence · shortcuts 1–5</p>:rating!==null?<div className="mt-3 text-center"><p className="text-sm font-bold text-emerald-300">{rating===5?'100% Mastered — keep it fresh!':`Confidence rated ${rating}/5`}</p><button type="button" onClick={()=>{setRating(null);setFlipped(false)}} className="mt-2 rounded-full border border-cyan-400/40 px-4 py-2 text-xs font-black text-cyan-200">↻ Drill Again</button></div>:<div className="confidence-rating mt-3 grid grid-cols-5 gap-1.5 sm:gap-2">{ratingOptions.map(([value,label,classes])=><button key={value} onClick={()=>rate(Number(value))} className={`min-h-[58px] rounded-xl border px-1 py-1.5 text-center transition hover:-translate-y-0.5 ${classes}`}><span className="block text-lg font-black">{value}</span><span className="block text-[9px] font-bold leading-tight sm:text-[10px]">{label}</span></button>)}</div>}
  </article>
}

function CardFace({label,text,back=false}) {
  return <div className={`absolute inset-0 flex flex-col justify-between rounded-[28px] border p-6 sm:p-8 [backface-visibility:hidden] ${back?'border-emerald-500/30 bg-emerald-950/30 [transform:rotateY(180deg)]':'border-cyan-500/30 bg-gradient-to-br from-cyan-950/50 to-zinc-900/95'}`}><div><p className={`text-xs font-bold uppercase tracking-[0.2em] ${back?'text-emerald-400':'text-cyan-300'}`}>{label}</p><h2 className="mt-5 text-2xl font-bold leading-snug sm:text-3xl">{text}</h2></div><p className="text-center text-xs text-zinc-500">Tap to flip</p></div>
}

function VisualDiagram({topic='',title='',cardId='',onHotspot,stemData,stemKind}) {
  const text=`${topic} ${title}`.toLowerCase()
  const focus=title.toLowerCase()
  const [tip,setTip]=useState('')
  const hit=(label,explanation)=>(event)=>{event.stopPropagation();setTip(explanation);onHotspot?.(cardId,label)}
  const hotspot=(x,y,label,explanation,color='#818cf8')=><g key={label} role="button" tabIndex="0" onClick={hit(label,explanation)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();hit(label,explanation)(e)}}} className="cursor-pointer"><circle cx={x} cy={y} r="17" fill={color} opacity=".18"/><circle cx={x} cy={y} r="9" fill={color}/><text x={x} y={y+3} textAnchor="middle" fill="#09090b" fontSize="8" fontWeight="900">i</text></g>
  const edgeTicks=(start,end,count,color)=>{
    const dx=end[0]-start[0],dy=end[1]-start[1],length=Math.hypot(dx,dy)||1
    const tangent=[dx/length,dy/length],normal=[-dy/length,dx/length]
    return Array.from({length:count},(_,index)=>{
      const offset=(index-(count-1)/2)*5
      const x=(start[0]+end[0])/2+tangent[0]*offset,y=(start[1]+end[1])/2+tangent[1]*offset
      return <path key={`${start.join(',')}-${end.join(',')}-${index}`} d={`M${x-normal[0]*5} ${y-normal[1]*5} L${x+normal[0]*5} ${y+normal[1]*5}`} stroke={color} strokeWidth="2.5" strokeLinecap="round"/>
    })
  }
  let diagram
  if(stemKind==='right-triangle'||stemKind==='triangle-45-45-90'||stemKind==='triangle-30-60-90'){
    const sideA=stemData?.a??'?'
    const sideB=stemData?.b??'?'
    diagram=<><path d="M56 140 L56 42 L218 140 Z" fill="#312e81" fillOpacity=".75" stroke="#a5b4fc" strokeWidth="4"/><path d="M56 120 L76 120 L76 140" fill="none" stroke="#fbbf24" strokeWidth="3"/><text x="34" y="95" fill="#67e8f9" fontSize="15" fontWeight="800">{sideA}</text><text x="125" y="160" fill="#67e8f9" fontSize="15" fontWeight="800">{sideB}</text><text x="145" y="86" fill="#fbbf24" fontSize="17" fontWeight="900">?</text><text x="246" y="70" fill="#f4f4f5" fontSize="12">{stemKind==='right-triangle'?'Legs':'Special ratio'}</text><text x="246" y="95" fill="#6ee7b7" fontSize="15" fontWeight="800">{sideA} · {sideB} · ?</text>{hotspot(56,42,'Known side','The two labeled legs are the given side lengths.','#22d3ee')}{hotspot(218,140,'Unknown side','Find the hypotenuse or missing special-triangle side.','#fbbf24')}</>
  }else if(stemKind==='triangle-congruence'){
    const first=[[36,132],[80,40],[124,132]],second=[[236,132],[280,40],[324,132]]
    const sideLabels=[[62,91],[104,91],[80,145]]
    diagram=<>{[first,second].map((points,index)=><g key={index}><polygon points={points.map(point=>point.join(',')).join(' ')} fill={index?'#064e3b':'#312e81'} fillOpacity=".7" stroke={index?'#6ee7b7':'#a5b4fc'} strokeWidth="3"/>{points.map((point,side)=>edgeTicks(point,points[(side+1)%3],1,['#fbbf24','#22d3ee','#c084fc'][side]))}{points.map((point,vertex)=><text key={vertex} x={point[0]+(vertex===1?0:-9)} y={point[1]+(vertex===1?-8:16)} fill="#f4f4f5" fontSize="11">{index?['D','E','F'][vertex]:['A','B','C'][vertex]}</text>)}</g>)}{sideLabels.map(([x,y],index)=><text key={index} x={x} y={y} textAnchor="middle" fill="#fbbf24" fontSize="10" fontWeight="800">{[stemData?.a,stemData?.b,stemData?.c][index]} cm</text>)}<text x="180" y="27" textAnchor="middle" fill="#fbbf24" fontSize="13" fontWeight="800">SSS · equal side pairs</text>{hotspot(80,40,'Corresponding sides','All three matching side pairs have the same measured lengths.','#22d3ee')}</>
  }else if(stemKind==='density'||stemKind==='force'||stemKind==='speed-distance'||stemKind==='reaction-ratio'){
    const first=stemKind==='density'?`mass = ${stemData?.mass} g`:stemKind==='force'?`mass = ${stemData?.mass} kg`:stemKind==='speed-distance'?`speed = ${stemData?.speed} km/h`:`batches = ${stemData?.batches}`
    const second=stemKind==='density'?`volume = ${stemData?.volume} mL`:stemKind==='force'?`acceleration = ${stemData?.acceleration} m/s²`:stemKind==='speed-distance'?`time = ${stemData?.hours} h`:`per batch = ${stemData?.unitsPerBatch}`
    const formula=stemKind==='density'?'density = mass ÷ volume':stemKind==='force'?'F = mass × acceleration':stemKind==='speed-distance'?'distance = speed × time':'total = batches × units'
    diagram=<><rect x="28" y="30" width="145" height="46" rx="12" fill="#312e81" stroke="#a5b4fc" strokeWidth="2"/><text x="100" y="58" textAnchor="middle" fill="white" fontSize="13" fontWeight="700">{first}</text><rect x="28" y="94" width="145" height="46" rx="12" fill="#064e3b" stroke="#34d399" strokeWidth="2"/><text x="100" y="122" textAnchor="middle" fill="white" fontSize="13" fontWeight="700">{second}</text><path d="M183 85 H222 M215 78 L224 85 L215 92" fill="none" stroke="#fbbf24" strokeWidth="3"/><text x="235" y="76" fill="#c4b5fd" fontSize="12">{formula}</text><text x="235" y="105" fill="#fbbf24" fontSize="16" fontWeight="900">result = ?</text>{hotspot(100,30,'Given values','Use both measured values in the displayed relationship.','#a5b4fc')}{hotspot(250,110,'Unknown result','Substitute the given values, then calculate the requested quantity.','#fbbf24')}</>
  }else if(stemKind==='circle-circumference'){
    diagram=<><circle cx="110" cy="85" r="52" fill="#312e81" stroke="#a5b4fc" strokeWidth="3"/><circle cx="110" cy="85" r="5" fill="#fbbf24"/><path d="M110 85 L162 85" stroke="#34d399" strokeWidth="3"/><text x="126" y="78" fill="#f4f4f5" fontSize="12">r = {stemData?.radius}</text><text x="205" y="75" fill="#c4b5fd" fontSize="13">C = 2πr</text><text x="205" y="102" fill="#6ee7b7" fontSize="13">C = ?</text>{hotspot(110,85,'Center','A radius runs from the center to the circumference.','#fbbf24')}{hotspot(162,85,'Radius','The given radius is used in C = 2πr.','#34d399')}</>
  }else if(stemKind==='linear-equation'){
    diagram=<><rect x="25" y="45" width="118" height="52" rx="12" fill="#312e81" stroke="#a5b4fc" strokeWidth="2"/><text x="84" y="77" textAnchor="middle" fill="white" fontSize="17" fontWeight="800">{stemData?.coefficient}x + {stemData?.constant}</text><text x="161" y="77" fill="#fbbf24" fontSize="18">=</text><rect x="190" y="45" width="90" height="52" rx="12" fill="#064e3b" stroke="#34d399" strokeWidth="2"/><text x="235" y="77" textAnchor="middle" fill="white" fontSize="17" fontWeight="800">{(stemData?.coefficient||0)*(stemData?.x||0)+(stemData?.constant||0)}</text><text x="300" y="77" fill="#fbbf24" fontSize="18">x = ?</text>{hotspot(84,45,'Equation','Undo the constant operation, then divide by the coefficient.','#a5b4fc')}</>
  }else if(text.includes('computer science')||text.includes('algorithm')||text.includes('logic gate')||text.includes('binary')||text.includes('network')||text.includes('if/else')){
    diagram=<><path d="M58 84 H118 M176 84 H242" stroke="#fbbf24" strokeWidth="3"/><path d="M111 77 L121 84 L111 91 M235 77 L245 84 L235 91" fill="none" stroke="#fbbf24" strokeWidth="3"/><path d="M28 52 Q58 52 88 84 Q58 116 28 116 Z" fill="#312e81" stroke="#a5b4fc" strokeWidth="3"/><text x="54" y="89" textAnchor="middle" fill="white" fontSize="13" fontWeight="700">{focus.includes('or')?'OR':'AND'}</text><circle cx="150" cy="84" r="26" fill="#064e3b" stroke="#6ee7b7" strokeWidth="3"/><text x="150" y="89" textAnchor="middle" fill="white" fontSize="12" fontWeight="700">IF</text><rect x="250" y="58" width="82" height="52" rx="12" fill="#713f12" stroke="#fbbf24" strokeWidth="2"/><text x="291" y="81" textAnchor="middle" fill="white" fontSize="12">OUTPUT</text><text x="291" y="98" textAnchor="middle" fill="#fde68a" fontSize="10">result</text>{hotspot(54,52,'Logic inputs','A logic gate combines input values according to a truth rule.','#a5b4fc')}{hotspot(150,110,'Decision','An if/else condition chooses which branch runs.','#34d399')}{hotspot(291,58,'Output','The algorithm produces an output from its inputs.','#fbbf24')}</>
  }else if(text.includes('english')||text.includes('literature')||text.includes('claim')||text.includes('freytag')||text.includes('argument')){
    diagram=<><path d="M28 140 H330 M38 137 L100 105 L162 54 L216 24 L270 75 L326 137" fill="none" stroke="#c084fc" strokeWidth="4"/><circle cx="100" cy="105" r="6" fill="#818cf8"/><circle cx="216" cy="24" r="7" fill="#fbbf24"/><circle cx="270" cy="75" r="6" fill="#34d399"/><text x="62" y="158" fill="#c4b5fd" fontSize="10">Exposition</text><text x="136" y="47" fill="#c4b5fd" fontSize="10">Rising action</text><text x="216" y="17" textAnchor="middle" fill="#fde68a" fontSize="10">Climax</text><text x="270" y="96" fill="#6ee7b7" fontSize="10">Falling action</text><text x="313" y="158" textAnchor="end" fill="#c4b5fd" fontSize="10">Resolution</text>{hotspot(100,105,'Evidence','Specific evidence supports the central claim.','#818cf8')}{hotspot(216,24,'Turning point','The climax is the story’s highest-tension turning point.','#fbbf24')}{hotspot(270,75,'Reasoning','Reasoning connects evidence to its larger meaning.','#34d399')}</>
  }else if((text.includes('algebra')||text.includes('quadratic')||text.includes('parabola'))&&(text.includes('quadratic')||text.includes('parabola')||text.includes('vertex')||text.includes('intercept'))){
    diagram=<><path d="M48 145 V25 M48 145 H195" stroke="#d4d4d8" strokeWidth="2"/>{[-2,-1,0,1,2].map((n,i)=><g key={n}><path d={`M${72+i*25} 32 V145 M48 ${45+i*22} H195`} stroke="#3f3f46" strokeWidth="1"/><text x={72+i*25} y="160" fill="#a1a1aa" fontSize="9" textAnchor="middle">{n}</text></g>)}<path d="M70 45 Q120 150 170 45" fill="none" stroke="#34d399" strokeWidth="4"/><circle cx="120" cy="145" r="5" fill="#fbbf24"/><circle cx="95" cy="95" r="4" fill="#f43f5e"/><circle cx="145" cy="95" r="4" fill="#f43f5e"/><text x="208" y="55" fill="#fbbf24" fontSize="11">vertex</text><text x="208" y="84" fill="#fb7185" fontSize="11">x-intercepts</text><text x="208" y="113" fill="#6ee7b7" fontSize="11">y = ax² + bx + c</text>{hotspot(120,145,'Vertex','The vertex is the turning point and gives the parabola’s minimum or maximum.','#fbbf24')}{hotspot(95,95,'Intercept','An x-intercept is where the graph crosses the x-axis.','#f43f5e')}</>
  }else if(text.includes('congruence')||text.includes('congruent')){
    const triangles=[[[36,132],[80,40],[124,132]],[[236,132],[280,40],[324,132]]]
    const colors=['#fbbf24','#22d3ee','#c084fc']
    diagram=<>{triangles.map((points,index)=><g key={index}><polygon points={points.map(point=>point.join(',')).join(' ')} fill={index?'#064e3b':'#312e81'} fillOpacity=".75" stroke={index?'#6ee7b7':'#a5b4fc'} strokeWidth="3"/>{points.map((point,i)=><text key={i} x={point[0]+(i===1?0:-9)} y={point[1]+(i===1?-8:16)} fill="#f4f4f5" fontSize="12" fontWeight="700">{index?['D','E','F'][i]:['A','B','C'][i]}</text>)}{points.map((point,i)=>edgeTicks(point,points[(i+1)%3],i+1,colors[i]))}</g>)}<path d="M55 128 A22 22 0 0 1 47 108 M255 128 A22 22 0 0 1 247 108" fill="none" stroke="#fb7185" strokeWidth="3"/><text x="180" y="80" textAnchor="middle" fill="#fbbf24" fontSize="14" fontWeight="700">SSS · SAS · ASA</text>{hotspot(80,40,'Matching side marks','Each tick group is centered on its side and drawn perpendicular to that side.','#fbbf24')}{hotspot(55,128,'Matching angle arcs','The marked vertices show a corresponding angle pair.','#fb7185')}</>
  }else if(text.includes('circle')){
    diagram=<><circle cx="105" cy="85" r="52" fill="#312e81" stroke="#a5b4fc" strokeWidth="3"/><circle cx="105" cy="85" r="5" fill="#fbbf24"/><path d="M105 85 L157 85" stroke="#34d399" strokeWidth="3"/><path d="M68 49 A52 52 0 0 1 145 48" fill="none" stroke="#f43f5e" strokeWidth="4"/><text x="117" y="79" fill="#f4f4f5" fontSize="12">r</text><text x="210" y="67" fill="#c4b5fd" fontSize="13">Central angle</text><text x="210" y="92" fill="#6ee7b7" fontSize="13">Radius</text><text x="210" y="117" fill="#fb7185" fontSize="13">Arc</text>{hotspot(105,85,'Center','A radius begins at the circle center.','#fbbf24')}{hotspot(155,85,'Radius','The radius reaches from center to circumference.','#34d399')}</>
  }else if(text.includes('coordinate')||text.includes('slope')){
    diagram=<><path d="M55 145 V28 M55 145 H190" stroke="#a1a1aa" strokeWidth="2"/>{[0,1,2,3,4].map(i=><g key={i}><path d={`M ${75+i*24} 35 V145`} stroke="#3f3f46"/><path d={`M55 ${45+i*23} H190`} stroke="#3f3f46"/></g>)}<path d="M67 130 L174 47" stroke="#34d399" strokeWidth="4"/><circle cx="91" cy="112" r="5" fill="#fbbf24"/><circle cx="151" cy="65" r="5" fill="#fbbf24"/><text x="220" y="66" fill="#f4f4f5" fontSize="13">rise</text><text x="220" y="91" fill="#fbbf24" fontSize="13">run</text>{hotspot(91,112,'Point','A coordinate point is an ordered pair (x, y).','#fbbf24')}{hotspot(151,65,'Slope','Slope is rise divided by run between two points.','#34d399')}</>
  }else if(text.includes('triangle sum')||text.includes('interior angles')){
    diagram=<><path d="M42 145 L115 28 L195 145 Z" fill="#312e81" stroke="#a5b4fc" strokeWidth="4"/><path d="M59 145 A20 20 0 0 1 53 128 M181 145 A22 22 0 0 0 187 128 M101 51 A19 19 0 0 1 129 51" fill="none" stroke="#34d399" strokeWidth="4"/><text x="60" y="130" fill="#fbbf24" fontSize="13">α</text><text x="172" y="130" fill="#fbbf24" fontSize="13">β</text><text x="112" y="67" fill="#fbbf24" fontSize="13">γ</text><text x="245" y="75" fill="#f4f4f5" fontSize="15">α + β + γ</text><text x="267" y="102" fill="#6ee7b7" fontSize="17" fontWeight="700">= 180°</text>{hotspot(115,28,'Angle sum','The three interior angles together make a straight angle of 180 degrees.','#34d399')}{hotspot(42,145,'Interior angle','This corner contributes to the triangle’s 180-degree total.','#fbbf24')}</>
  }else if(focus.includes('conservation')||focus.includes('mass')){
    diagram=<><rect x="24" y="45" width="110" height="70" rx="14" fill="#312e81" stroke="#a5b4fc" strokeWidth="2"/><text x="79" y="75" textAnchor="middle" fill="white" fontSize="13">Reactants</text><text x="79" y="96" textAnchor="middle" fill="#c4b5fd" fontSize="11">atoms in</text><path d="M145 80 H213 M205 72 L215 80 L205 88" stroke="#fbbf24" strokeWidth="3" fill="none"/><rect x="225" y="45" width="110" height="70" rx="14" fill="#064e3b" stroke="#34d399" strokeWidth="2"/><text x="280" y="75" textAnchor="middle" fill="white" fontSize="13">Products</text><text x="280" y="96" textAnchor="middle" fill="#6ee7b7" fontSize="11">same atoms out</text>{hotspot(79,45,'Reactant atoms','Count each atom before the reaction begins.','#a5b4fc')}{hotspot(280,115,'Conserved mass','Reactions rearrange atoms; they do not create or destroy matter.','#34d399')}</>
  }else if(text.includes('geometry')||text.includes('triangle')||text.includes('similarity')){
    diagram=<><path d="M50 145 L50 35 L205 145 Z" fill="#312e81" stroke="#a5b4fc" strokeWidth="4"/><path d="M50 125 L70 125 L70 145" fill="none" stroke="#fbbf24" strokeWidth="3"/><path d="M65 145 A20 20 0 0 1 50 130" fill="none" stroke="#34d399" strokeWidth="4"/><text x="36" y="92" fill="#c4b5fd" fontSize="14" fontWeight="700">a</text><text x="123" y="160" fill="#c4b5fd" fontSize="14" fontWeight="700">b</text><text x="137" y="83" fill="#c4b5fd" fontSize="14" fontWeight="700">c</text><text x="225" y="62" fill="#f4f4f5" fontSize="14">a² + b² = c²</text>{hotspot(50,35,'Right angle','The square marker identifies a 90° angle.','#fbbf24')}{hotspot(205,145,'Hypotenuse','The side opposite the right angle is the hypotenuse.','#34d399')}</>
  }else if(text.includes('algebra')||text.includes('equation')||text.includes('function')){
    diagram=<><rect x="24" y="30" width="92" height="48" rx="12" fill="#312e81" stroke="#818cf8"/><text x="70" y="59" textAnchor="middle" fill="white" fontSize="17" fontWeight="700">2x + 4</text><path d="M120 54 H154" stroke="#fbbf24" strokeWidth="3"/><path d="M148 48 L156 54 L148 60" fill="none" stroke="#fbbf24" strokeWidth="3"/><rect x="160" y="30" width="92" height="48" rx="12" fill="#064e3b" stroke="#34d399"/><text x="206" y="59" textAnchor="middle" fill="white" fontSize="17" fontWeight="700">2x = 10</text><path d="M256 54 H290" stroke="#fbbf24" strokeWidth="3"/><path d="M284 48 L292 54 L284 60" fill="none" stroke="#fbbf24" strokeWidth="3"/><text x="312" y="59" fill="#fbbf24" fontSize="17" fontWeight="700">x=5</text>{hotspot(70,30,'Balance','Subtract 4 from both sides to keep the equation balanced.')}{hotspot(206,78,'Isolate x','Divide both sides by 2 to solve for x.','#34d399')}</>
  }else if(focus.includes('chem')||focus.includes('atom')||focus.includes('bond')||focus.includes('electron')||focus.includes('reaction')||focus.includes('molecule')||focus.includes('acid')||/\bph\b/.test(focus)){
    diagram=<><circle cx="110" cy="85" r="17" fill="#f43f5e"/><circle cx="130" cy="85" r="17" fill="#6366f1"/><text x="119" y="90" textAnchor="middle" fill="white" fontSize="10" fontWeight="700">p+n</text><ellipse cx="120" cy="85" rx="65" ry="28" fill="none" stroke="#22d3ee" strokeWidth="2"/><ellipse cx="120" cy="85" rx="65" ry="28" fill="none" stroke="#22d3ee" strokeWidth="2" transform="rotate(60 120 85)"/><circle cx="185" cy="85" r="5" fill="#fbbf24"/><circle cx="88" cy="31" r="5" fill="#fbbf24"/><circle cx="86" cy="139" r="5" fill="#fbbf24"/><text x="230" y="68" fill="#f4f4f5" fontSize="13">Nucleus</text><text x="230" y="92" fill="#22d3ee" fontSize="13">Electron shell</text>{hotspot(120,85,'Nucleus','Protons and neutrons cluster in the dense center.','#f43f5e')}{hotspot(185,85,'Electron','Electrons occupy regions around the nucleus.','#fbbf24')}</>
  }else if(focus.includes('earth')||focus.includes('rock')||focus.includes('water')||focus.includes('ocean')||focus.includes('crust')||focus.includes('boundary')||focus.includes('magma')||(!focus&&text.includes('earth'))){
    diagram=<><path d="M65 60 C95 15 145 15 175 60" fill="none" stroke="#38bdf8" strokeWidth="4"/><path d="M180 68 C210 112 180 145 135 145" fill="none" stroke="#34d399" strokeWidth="4"/><path d="M125 145 C75 145 45 112 60 70" fill="none" stroke="#f59e0b" strokeWidth="4"/><rect x="38" y="53" width="80" height="35" rx="10" fill="#164e63"/><text x="78" y="75" textAnchor="middle" fill="white" fontSize="11">Evaporation</text><rect x="145" y="53" width="80" height="35" rx="10" fill="#064e3b"/><text x="185" y="75" textAnchor="middle" fill="white" fontSize="11">Condense</text><rect x="92" y="120" width="80" height="35" rx="10" fill="#713f12"/><text x="132" y="142" textAnchor="middle" fill="white" fontSize="11">Precipitate</text>{hotspot(78,53,'Evaporation','Sunlight turns liquid water into vapor.','#38bdf8')}{hotspot(185,88,'Condensation','Cooling vapor forms clouds.','#34d399')}</>
  }else if(text.includes('spanish')||text.includes('conversation')||text.includes('subjunctive')){
    diagram=<><path d="M28 25 Q28 10 45 10 H165 Q180 10 180 25 V62 Q180 77 165 77 H90 L68 94 V77 H45 Q28 77 28 62 Z" fill="#312e81" stroke="#a78bfa" strokeWidth="2"/><text x="104" y="42" textAnchor="middle" fill="white" fontSize="14">Espero que…</text><text x="104" y="61" textAnchor="middle" fill="#fbbf24" fontSize="12">subjunctive</text><path d="M190 88 Q190 73 207 73 H320 Q337 73 337 88 V119 Q337 134 320 134 H270 L250 148 V134 H207 Q190 134 190 119 Z" fill="#064e3b" stroke="#34d399" strokeWidth="2"/><text x="263" y="101" textAnchor="middle" fill="white" fontSize="13">…que vengas</text><text x="263" y="120" textAnchor="middle" fill="#6ee7b7" fontSize="11">verb form</text>{hotspot(165,25,'Trigger phrase','“Espero que” expresses a wish and cues the subjunctive.','#fbbf24')}{hotspot(320,119,'Conjugated verb','The verb after que changes to match the subjunctive mood.','#34d399')}</>
  }else if(text.includes('history')||text.includes('historical')||text.includes('industrial')||text.includes('reformation')){
    diagram=<><path d="M47 82 H313" stroke="#52525b" strokeWidth="4"/><circle cx="78" cy="82" r="11" fill="#818cf8"/><circle cx="180" cy="82" r="11" fill="#fbbf24"/><circle cx="282" cy="82" r="11" fill="#34d399"/><rect x="24" y="25" width="108" height="42" rx="10" fill="#312e81"/><text x="78" y="51" textAnchor="middle" fill="white" fontSize="12">Cause</text><rect x="126" y="105" width="108" height="42" rx="10" fill="#713f12"/><text x="180" y="131" textAnchor="middle" fill="white" fontSize="12">Event</text><rect x="228" y="25" width="108" height="42" rx="10" fill="#064e3b"/><text x="282" y="51" textAnchor="middle" fill="white" fontSize="12">Impact</text>{hotspot(78,82,'Cause','Conditions and choices that set the event in motion.','#818cf8')}{hotspot(180,82,'Event','The turning point connects causes to later outcomes.','#fbbf24')}{hotspot(282,82,'Impact','An effect changes people, institutions, or ideas.','#34d399')}</>
  }else{
    diagram=<><path d="M50 140 L115 26 L180 140 Z" fill="#312e81" stroke="#a5b4fc" strokeWidth="3"/><path d="M180 82 H230" stroke="#fbbf24" strokeWidth="3"/><path d="M224 76 L232 82 L224 88" fill="none" stroke="#fbbf24" strokeWidth="3"/><rect x="237" y="58" width="90" height="48" rx="10" fill="#713f12" stroke="#fbbf24"/><text x="115" y="98" textAnchor="middle" fill="white" fontSize="12" fontWeight="700">Claim</text><text x="282" y="86" textAnchor="middle" fill="white" fontSize="12" fontWeight="700">Impact</text><text x="58" y="157" fill="#c4b5fd" fontSize="10">Evidence builds argument</text>{hotspot(115,26,'Claim','A focused claim anchors the argument.','#a78bfa')}{hotspot(282,58,'Impact','The conclusion explains why the evidence matters.','#fbbf24')}</>
  }
  return <div className="relative mx-auto mt-3 w-full max-w-md"><svg role="img" aria-label={`${topic} visual diagram`} viewBox="0 0 360 170" className="h-40 w-full sm:h-48">{diagram}</svg>{tip&&<div role="status" className="absolute bottom-1 left-1/2 -translate-x-1/2 rounded-xl border border-indigo-500/40 bg-zinc-950/95 px-3 py-2 text-xs text-zinc-200 shadow-xl">{tip} <button onClick={()=>setTip('')} className="ml-2 text-indigo-300">×</button></div>}</div>
}

function formatTutorAnswer(text,card) {
  const lines=text.split('\n').map(line=>line.trim()).filter(line=>line&&!/^(Subject|Topic|Student request|Question|Concept|Bullets|Answer|Return):/i.test(line))
  const bulletLines=lines.filter(line=>/^[-•]/.test(line)).map(line=>line.replace(/^[-•]\s*/, '').replace(/^(Takeaway\s*\d+:?\s*)/i,'').trim()).slice(0,3)
  const tipLine=lines.find(line=>/^Exam tip:/i.test(line))||''
  const prose=lines.find(line=>!/^[-•]/.test(line)&&!/^Exam tip:/i.test(line))||''
  const summary=prose.replace(/^(Summary|TL;DR):\s*/i,'').trim()
  const firstSentence=summary.match(/^[\s\S]*?[.!?](?=\s|$)/)?.[0]||summary
  const answer=card.answer||card.rubricAnswer||card.options?.[card.correct]||card.bullets?.[0]||card.title||card.question||'Review the key idea'
  const fallback=card.type==='concept'?card.bullets||[]:card.type==='quiz'?[card.question,`Correct answer: ${card.options?.[card.correct]||''}`,`Remember: ${card.options?.[card.correct]||''}`]:card.type==='written'?[card.question,...(card.keyConcepts||[card.rubricAnswer])]:[card.question,card.answer,`Key fact: ${card.answer}`]
  const bullets=bulletLines.length?bulletLines:fallback.filter(Boolean).slice(0,3)
  while(bullets.length<3)bullets.push(answer)
  return {tldr:firstSentence||answer,bullets:bullets.slice(0,3),tip:tipLine||`Exam tip: Connect the card's key fact to the exact question.`}
}

function TutorAnswer({text,card,subjectName,onHotspot}) {
  const f=formatTutorAnswer(text,card)
  const [speaking,setSpeaking]=useState(false)
  const utteranceRef=useRef(null)
  const stopAudio=()=>{window.speechSynthesis?.cancel();utteranceRef.current=null;setSpeaking(false)}
  useEffect(()=>()=>window.speechSynthesis?.cancel(),[])
  const toggleAudio=()=>{
    if(speaking){stopAudio();return}
    if(!('speechSynthesis'in window))return
    const utterance=new SpeechSynthesisUtterance(`${f.tldr} ${f.bullets.join('. ')}`)
    utterance.onend=()=>setSpeaking(false)
    utterance.onerror=()=>setSpeaking(false)
    utteranceRef.current=utterance
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utterance)
    setSpeaking(true)
  }
  const icons=['💡','🔎','🎯']
  return <div className="mr-2 rounded-2xl border border-indigo-500/25 bg-zinc-900 p-5 text-base leading-relaxed sm:p-6 sm:text-lg"><div className="flex items-start justify-between gap-3"><p className="font-bold text-indigo-300">Summary: {f.tldr}</p><button onClick={toggleAudio} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold ${speaking?'border-rose-400 bg-rose-500/15 text-rose-300':'border-zinc-700 text-zinc-300'}`}>{speaking?<><X size={13} className="mr-1 inline"/>Stop Audio</>:<><Volume2 size={14} className="mr-1 inline"/>Read Aloud</>}</button></div><ul className="mt-4 space-y-2 text-zinc-300">{f.bullets.map((b,i)=><li key={`${i}-${b}`} className="flex gap-2"><span>{icons[i]}</span><span>{b}</span></li>)}</ul><p className="mt-4 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-sm text-amber-200">{f.tip}</p><VisualDiagram topic={subjectName} title={card.title||card.question||card.topic} cardId={card.id} onHotspot={onHotspot}/></div>
}

function QuizCard({card,subjectName,onXp,onResult,muted,redemption=false,onComplete,onHotspot,onReroll,fever=false}) {
  const [selected,setSelected]=useState(null)
  const choose=(i)=>{if(selected!==null)return;setSelected(i);const correct=i===card.correct;onResult(card.id,correct);playTone(correct?'right':'wrong',muted);if(correct){onXp((card.xp||25)*(redemption?2:1)*(fever?2:1));onComplete?.()}}
  return <article className="feed-snap-card h-full snap-start px-1 py-3 md:px-8"><div className="mb-2 flex items-center gap-2"><span className="rounded-full bg-amber-500/15 px-2 py-1 text-[10px] font-bold uppercase tracking-widest text-amber-300">⚡ Rapid quiz</span><span className="text-xs text-zinc-500">{card.topic}</span>{card.stemKind&&<button type="button" onClick={()=>{setSelected(null);onReroll?.(card)}} className="ml-auto rounded-lg border border-amber-400/30 px-2 py-1 text-[10px] font-bold text-amber-200">🔄 New Numbers</button>}{redemption&&<span className="ml-auto rounded-full border border-orange-400/50 bg-orange-400/10 px-2 py-1 text-[10px] font-black text-orange-300">🔥 Redemption Round (2x XP)</span>}</div><div className="flex h-[calc(100%-38px)] flex-col overflow-y-auto rounded-[28px] border border-amber-500/30 bg-gradient-to-br from-amber-950/40 to-zinc-900/90 p-6 sm:p-8"><p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">Choose one{card.hint&&<span className="ml-2 rounded-full bg-cyan-500/15 px-2 py-1 text-cyan-200">{card.hint}</span>}</p>{card.visualDiagram!==false&&<VisualDiagram topic={`${subjectName||''} ${card.topic||'General Review'}`} title={card.question} cardId={card.id} onHotspot={onHotspot} stemData={card.stemData} stemKind={card.stemKind}/>}<h2 className="mt-2 text-xl font-bold leading-snug sm:text-2xl">{card.question}</h2><div className="mt-auto grid gap-3">{card.options.map((o,i)=><button key={o} onClick={()=>choose(i)} className={`min-h-14 rounded-2xl border px-4 text-left text-base font-semibold ${selected!==null&&i===card.correct?'border-emerald-400 bg-emerald-500 text-zinc-950':selected===i?'border-rose-500 bg-rose-500/15 text-rose-300':'border-zinc-700 bg-zinc-950/60'}`}><span className="mr-3 inline-flex h-7 w-7 items-center justify-center rounded-lg bg-black/20">{i+1}</span>{o}</button>)}</div></div></article>
}

function WrittenCard({card,onXp,onGrade,onComplete,onReroll,fever=false}) {
  const [answer,setAnswer]=useState('')
  const [scratchpad,setScratchpad]=useState('')
  const [scratchOpen,setScratchOpen]=useState(false)
  const [listening,setListening]=useState(false)
  const [voiceMessage,setVoiceMessage]=useState('')
  const [grading,setGrading]=useState(false)
  const gradingRef=useRef(false)
  const [result,setResult]=useState(null)
  const [error,setError]=useState('')
  const [bestXp,setBestXp]=useState(0)
  const [showModel,setShowModel]=useState(false)
  const completedRef=useRef(false)
  const recognitionRef=useRef(null)
  useEffect(()=>()=>recognitionRef.current?.stop(),[])
  const dictate=()=>{
    const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition
    if(!SpeechRecognition){setVoiceMessage('Voice answers are not supported in this browser.');return}
    const recognition=new SpeechRecognition()
    recognition.lang='en-US'
    recognition.interimResults=false
    recognition.onresult=event=>setAnswer(value=>`${value}${value?' ':''}${event.results[0][0].transcript}`)
    recognition.onerror=()=>setVoiceMessage('Microphone unavailable. Check browser permissions.')
    recognition.onend=()=>setListening(false)
    recognitionRef.current=recognition
    setVoiceMessage('')
    setListening(true)
    recognition.start()
  }
  const submit=async()=>{
    if(!answer.trim()||gradingRef.current)return
    gradingRef.current=true
    setGrading(true)
    setError('')
    try {
      const grade=await gradeWrittenAnswer(answer,card.rubricAnswer,card.keyConcepts,card.writtenType)
      const earned=Math.max(0,grade.xp-bestXp)
      setBestXp(Math.max(bestXp,grade.xp))
      setResult(grade)
      const firstSubmission=!completedRef.current
      onGrade?.(card,grade,firstSubmission)
      if(firstSubmission){completedRef.current=true;onComplete?.()}
      if(earned)onXp(earned*(fever?2:1))
    } catch {
      setError('Grading could not complete. Please try again.')
    } finally {
      gradingRef.current=false
      setGrading(false)
    }
  }
  return <article className="feed-snap-card h-full snap-start px-1 py-3 md:px-8">
    <div className="mb-2 flex items-center gap-2"><span className="rounded-full bg-emerald-500/15 px-2 py-1 text-[10px] font-bold uppercase tracking-widest text-emerald-300">✍️ {card.writtenType==='long'?'Long Answer / FRQ':'Short Answer'}</span><span className="truncate text-xs text-zinc-500">{card.topic}</span>{card.stemKind&&<button type="button" onClick={()=>{setAnswer('');setResult(null);setError('');setBestXp(0);completedRef.current=false;onReroll?.(card)}} className="ml-auto rounded-lg border border-emerald-400/30 px-2 py-1 text-[10px] font-bold text-emerald-200">🔄 New Numbers</button>}</div>
    <div className="flex h-[calc(100%-38px)] flex-col overflow-y-auto rounded-[28px] border border-emerald-500/35 bg-gradient-to-br from-emerald-950/50 via-zinc-900 to-zinc-900 p-6 sm:p-8">
      <p className="text-xs font-black uppercase tracking-[0.2em] text-emerald-300">{card.writtenType==='long'?'Final Response Question':'Written Response'}</p>
      <h2 className="mt-3 text-xl font-bold leading-snug sm:text-2xl">{card.question}</h2>
      {card.stemKind&&<VisualDiagram topic={card.topic} title={card.question} cardId={card.id} stemData={card.stemData} stemKind={card.stemKind}/>}
      <div className="relative mt-4">
        <textarea value={answer} onChange={e=>setAnswer(e.target.value)} placeholder="Write your answer with evidence and reasoning..." className="h-32 w-full resize-y rounded-2xl border border-emerald-500/20 bg-zinc-950/80 p-4 pr-14 text-base leading-relaxed outline-none focus:border-emerald-400"/>
        <button type="button" onClick={dictate} aria-label="Voice answer" className={`absolute right-3 top-3 rounded-xl border p-2 ${listening?'animate-pulse border-rose-400 text-rose-300':'border-zinc-700 text-zinc-300'}`}><Mic size={18}/></button>
      </div>
      {(listening||voiceMessage)&&<p className="mt-1 text-xs text-rose-300">{listening?'Listening… speak your answer':voiceMessage}</p>}
      <button onClick={()=>setScratchOpen(value=>!value)} aria-expanded={scratchOpen} className="mt-2 self-start rounded-full border border-zinc-700 px-3 py-1.5 text-xs font-bold text-zinc-300">{scratchOpen?'−':'+'} 🧮 Scratchpad</button>
      {scratchOpen&&<textarea value={scratchpad} onChange={e=>setScratchpad(e.target.value)} placeholder="Work through calculations or outline your reasoning…" className="mt-2 h-20 w-full resize-y rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xs"/>}
      {error&&<p role="alert" className="mt-2 text-xs text-rose-300">{error}</p>}
      {result&&<div className="mt-3 rounded-2xl border border-zinc-700 bg-zinc-950/70 p-3">
        <div className="flex items-center justify-between"><span className={`text-2xl font-black ${result.score>=85?'text-emerald-300':'text-amber-300'}`}>{result.score}%</span><span className="text-xs font-black text-amber-300">+{result.xp*(fever?2:1)} XP · {result.score===100?'Mastered':result.score>=85?'Strong response':'Keep refining'}</span></div>
        {result.polarityAlert&&<p role="alert" className="mt-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-xs font-bold text-rose-200">{result.polarityAlert}</p>}
        <div className="mt-3 grid gap-2 sm:grid-cols-3">{result.scorecard?.map(item=><div key={item.label} className="rounded-lg border border-zinc-800 bg-zinc-900/80 p-2"><div className="flex justify-between gap-1 text-[10px]"><span className="font-semibold text-zinc-400">{item.label}</span><b className="text-zinc-200">{item.score}%</b></div><div className="mt-1 h-1 overflow-hidden rounded-full bg-zinc-800"><div className="h-full rounded-full bg-indigo-400" style={{width:`${item.score}%`}}/></div></div>)}</div>
        <div className="mt-2 flex flex-wrap gap-1.5">{result.concepts.map(concept=><span key={concept.text} className={`rounded-full px-2 py-1 text-[10px] font-bold ${concept.matched?'bg-emerald-500/15 text-emerald-300':'bg-amber-500/15 text-amber-200'}`}>{concept.matched?'✅':'⚠️'} {concept.text}</span>)}</div>
        <p className="mt-2 text-xs leading-relaxed text-zinc-300">{result.tip}</p>
        <button onClick={()=>setShowModel(value=>!value)} className="mt-2 text-xs font-bold text-indigo-300">{showModel?'Hide':'Show'} Model Answer</button>
        {showModel&&<p className="mt-2 rounded-xl bg-zinc-900 p-3 text-xs leading-relaxed text-zinc-200">{result.modelAnswer}</p>}
      </div>}
      <button onClick={submit} disabled={grading||!answer.trim()} className="mt-auto min-h-11 rounded-2xl bg-emerald-400 px-4 text-base font-black text-zinc-950 disabled:opacity-50">{grading?'Grading locally…':result&&result.score<85?'Revise & Regrade':'Submit for AI Grading'}</button>
    </div>
  </article>
}

function ConceptCard({card,subjectName,onTutor,onHotspot,onReroll}) {
  return <article className="feed-snap-card h-full snap-start px-1 py-3 md:px-8"><div className="mb-2 flex items-center gap-2"><span className="rounded-full bg-purple-500/15 px-2 py-1 text-[10px] font-bold uppercase tracking-widest text-purple-300">🧠 Concept</span><span className="text-xs text-zinc-500">{card.topic}</span>{card.stemKind&&<button type="button" onClick={()=>onReroll?.(card)} className="ml-auto rounded-lg border border-purple-400/30 px-2 py-1 text-[10px] font-bold text-purple-200">🔄 New Numbers</button>}</div><div className="flex h-[calc(100%-38px)] flex-col rounded-[28px] border border-purple-500/30 bg-gradient-to-br from-purple-950/40 to-zinc-900/90 p-6 sm:p-8"><div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-purple-500/15 text-purple-300"><Zap/></div><h2 className="mt-5 text-2xl font-bold sm:text-3xl">{card.title}</h2><VisualDiagram topic={`${subjectName||''} ${card.topic}`} title={card.title} cardId={card.id} onHotspot={onHotspot} stemData={card.stemData} stemKind={card.stemKind}/><ul className="mt-2 space-y-2">{card.bullets.map((b,i)=><li key={b} className="flex gap-3 text-base leading-relaxed sm:text-lg"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-purple-400 text-xs font-bold text-zinc-950">{i+1}</span>{b}</li>)}</ul><button onClick={()=>onTutor(card)} className="mt-auto h-12 rounded-2xl bg-indigo-500 text-base font-bold"><Brain size={19} className="mr-2 inline"/>Ask AI Tutor</button></div></article>
}

function TutorDrawer({card,subjectName,onClose,onHotspot}) {
  const [messages,setMessages]=useState(()=>card?[{role:'ai',text:buildCardWelcome(card,subjectName)}]:[])
  const [question,setQuestion]=useState('')
  const [thinking,setThinking]=useState(false)
  const [status,setStatus]=useState({label:'Ready',mode:'Fast Mode'})
  const [listening,setListening]=useState(false)
  const [voiceMessage,setVoiceMessage]=useState('')
  const [teaching,setTeaching]=useState(false)
  const [teachingText,setTeachingText]=useState('')
  const [teachingGrade,setTeachingGrade]=useState(null)
  const [gradingTeach,setGradingTeach]=useState(false)
  const [teachingError,setTeachingError]=useState('')
  const recognitionRef=useRef(null)
  useEffect(()=>setAIStatusListener(setStatus),[])
  useEffect(()=>()=>recognitionRef.current?.stop(),[])
  if(!card)return null
  const ask=async(text)=>{
    const promptText=(text||question).trim();if(!promptText)return
    setMessages(m=>[...m,{role:'user',text:promptText}]);setQuestion('');setThinking(true)
    const context=card.type==='quiz'?`Question: ${card.question}\nCorrect answer: ${card.options[card.correct]}`:card.type==='flashcard'?`Question: ${card.question}\nAnswer: ${card.answer}`:`Concept: ${card.title}\nBullets: ${(card.bullets||[]).join('; ')}`
    try {
      const answer=await generateLocalAnswer(`Subject: ${subjectName}\nTopic: ${card.topic}\n${context}\nStudent request: ${promptText}\nRespond with one complete summary sentence, three concrete card-specific takeaways, and one exam tip. Never repeat instructions or field labels.`)
      setMessages(m=>[...m,{role:'ai',text:answer}])
    } finally {setThinking(false)}
  }
  const dictate=(setTarget=setQuestion)=>{
    const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition
    if(!SpeechRecognition){setVoiceMessage('Voice typing is not supported in this browser.');return}
    const recognition=new SpeechRecognition();recognition.lang='en-US';recognition.interimResults=false
    recognition.onresult=event=>setTarget(v=>`${v}${v?' ':''}${event.results[0][0].transcript}`)
    recognition.onerror=()=>setVoiceMessage('Voice typing could not start. Check microphone permissions.')
    recognition.onend=()=>setListening(false)
    recognitionRef.current=recognition;setVoiceMessage('');setListening(true);recognition.start()
  }
  const gradeTeaching=async()=>{
    if(!teachingText.trim()||gradingTeach)return
    setGradingTeach(true);setTeachingError('')
    try {setTeachingGrade(await gradeTeachingExplanation(teachingText,card))}
    catch {setTeachingError('The explanation could not be graded. Try again.')}
    finally {setGradingTeach(false)}
  }
  const quizMe=()=>{
    const correctAnswer=card.answer||card.options?.[card.correct]||card.bullets?.[0]||card.title
    const prompt=card.question||`What is the key idea in ${card.title}?`
    setMessages(m=>[...m,{role:'mini',text:prompt,options:[correctAnswer,'A related but incorrect detail','The opposite of the key idea','An unrelated example'],correct:0}])
  }
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 backdrop-blur-sm sm:p-4" onClick={onClose}><section onClick={e=>e.stopPropagation()} className="flex h-[85vh] w-[95vw] max-w-4xl flex-col rounded-[30px] border border-zinc-700 bg-zinc-950 p-5 shadow-2xl sm:p-8"><div className="flex items-center justify-between border-b border-zinc-800 pb-4"><div><p className="text-xs font-bold uppercase tracking-widest text-indigo-400">AI Tutor</p><p className="mt-1 text-sm text-zinc-400">{subjectName} · {card.topic}</p></div><div className="flex items-center gap-2"><AIStatusPill status={status}/><button onClick={onClose} className="rounded-full border border-zinc-800 p-2"><X/></button></div></div><div className="flex-1 space-y-4 overflow-y-auto py-5 text-base leading-relaxed sm:text-lg">{messages.map((m,i)=>m.role==='ai'?<TutorAnswer key={i} text={m.text} card={card} subjectName={subjectName} onHotspot={onHotspot}/>:m.role==='mini'?<MiniCheck key={i} message={m}/>:<div key={i} className="ml-10 rounded-2xl bg-indigo-500 p-4 text-base">{m.text}</div>)}{thinking&&<div className="text-sm text-zinc-400">Thinking locally…</div>}
    {teaching&&<section className="rounded-2xl border border-fuchsia-500/30 bg-fuchsia-500/5 p-4"><div className="flex items-center justify-between"><h3 className="font-bold text-fuchsia-200">🎓 Teach the AI</h3><button onClick={()=>setTeaching(false)} aria-label="Close Teach the AI" className="text-zinc-400"><X size={18}/></button></div><p className="mt-1 text-sm text-zinc-400">Explain {card.topic||card.title||'this idea'} to a curious student in your own words.</p><textarea value={teachingText} onChange={e=>setTeachingText(e.target.value)} placeholder="Start with the main idea, then explain why it works…" className="mt-3 min-h-28 w-full rounded-xl border border-zinc-700 bg-zinc-950 p-3 text-sm leading-relaxed"/><div className="mt-2 flex gap-2"><button type="button" onClick={()=>dictate(setTeachingText)} aria-label="Dictate explanation" className={`rounded-xl border p-2 ${listening?'animate-pulse border-rose-400 text-rose-300':'border-zinc-700 text-zinc-300'}`}><Mic size={18}/></button><button onClick={gradeTeaching} disabled={gradingTeach||!teachingText.trim()} className="rounded-xl bg-fuchsia-500 px-4 py-2 text-sm font-bold disabled:opacity-50">{gradingTeach?'Checking…':'Grade my explanation'}</button></div>{teachingError&&<p role="alert" className="mt-2 text-xs text-rose-300">{teachingError}</p>}{teachingGrade&&<div className="mt-3 rounded-xl border border-zinc-700 bg-zinc-950 p-3"><p className="font-black text-fuchsia-200">Clarity & accuracy · {teachingGrade.score}%</p><div className="mt-2 flex flex-wrap gap-1.5">{teachingGrade.concepts.map(concept=><span key={concept.text} className={`rounded-full px-2 py-1 text-[10px] font-bold ${concept.matched?'bg-emerald-500/15 text-emerald-300':'bg-amber-500/15 text-amber-200'}`}>{concept.matched?'✅':'⚠️'} {concept.text}</span>)}</div><p className="mt-2 text-sm">{teachingGrade.feedback}</p></div>}</section>}
  </div><div className="border-t border-zinc-800 pt-4"><div className="flex flex-wrap gap-2">{["Explain like I'm 12",'Real-world example','Memory trick','Visual diagram'].map(p=><button key={p} onClick={()=>ask(p)} className="rounded-full border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs font-bold text-indigo-300">{p}</button>)}<button onClick={quizMe} className="rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-300">Quiz me on this</button><button onClick={()=>setTeaching(value=>!value)} className="rounded-full border border-fuchsia-500/40 bg-fuchsia-500/10 px-3 py-2 text-xs font-bold text-fuchsia-200">🎓 Teach the AI</button></div><form onSubmit={e=>{e.preventDefault();ask()}} className="mt-3 flex gap-2"><input value={question} onChange={e=>setQuestion(e.target.value)} placeholder="Ask a follow-up..." className="h-12 min-w-0 flex-1 rounded-2xl border border-zinc-800 bg-zinc-900 px-4 text-base outline-none"/><button type="button" onClick={()=>dictate()} className={`h-12 w-12 shrink-0 rounded-2xl border ${listening?'animate-pulse border-rose-400 bg-rose-500/20 text-rose-300':'border-zinc-800 bg-zinc-900 text-zinc-300'}`} aria-label="Voice type"><Mic className="mx-auto" size={19}/></button><button disabled={thinking} className="h-12 w-12 shrink-0 rounded-2xl bg-indigo-500 disabled:opacity-50"><Send className="mx-auto" size={19}/></button></form>{(listening||voiceMessage)&&<p className="mt-2 text-xs text-rose-300">{listening?'Listening… speak now':voiceMessage}</p>}</div></section></div>
}

function MiniCheck({message}) {
  const [choice,setChoice]=useState(null)
  return <div className="mr-5 rounded-2xl border border-amber-500/30 bg-zinc-900 p-5"><p className="font-bold">{message.text}</p><div className="mt-3 grid gap-2">{message.options.map((option,i)=><button key={i} disabled={choice!==null} onClick={()=>setChoice(i)} className={`rounded-xl border p-3 text-left text-sm ${choice===i?(i===message.correct?'border-emerald-500 bg-emerald-500/15':'border-rose-500 bg-rose-500/15'):'border-zinc-700'}`}>{option}</button>)}</div>{choice!==null&&<p className={`mt-2 text-sm font-bold ${choice===message.correct?'text-emerald-300':'text-rose-300'}`}>{choice===message.correct?'Correct — nice recall!':'Not quite. Review the visual and try again next time.'}</p>}</div>
}

async function readUpload(file, progress=( ) => {}) {
  const ext=file.name.split('.').pop()?.toLowerCase()
  if(ext==='txt'||ext==='md') return await file.text()
  if(ext==='docx'){const buffer=await file.arrayBuffer();const result=await mammoth.extractRawText({arrayBuffer:buffer});return result.value}
  if(ext==='pdf'){
    const buffer=await file.arrayBuffer()
    const pdf=await pdfjsLib.getDocument({data:buffer}).promise
    let text=''
    for(let i=1;i<=pdf.numPages;i++){
      const page=await pdf.getPage(i)
      const content=await page.getTextContent()
      text+=content.items.map(x=>x.str).join(' ')+'\n'
    }
    if(text.trim().split(/\s+/).length>=8) return text
    progress('Scanning PDF pages with OCR...',0)
    let ocrText=''
    for(let i=1;i<=pdf.numPages;i++){
      progress(`Scanning page with OCR...`,Math.round((i-1)/pdf.numPages*100))
      const page=await pdf.getPage(i)
      const viewport=page.getViewport({scale:1.8})
      const canvas=document.createElement('canvas');canvas.width=viewport.width;canvas.height=viewport.height
      await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise
      const result=await recognize(canvas,'eng',{logger:m=>{if(m.status==='recognizing text')progress(`Scanning page with OCR... ${Math.round((m.progress||0)*100)}%`,Math.round(((i-1)+(m.progress||0))/pdf.numPages*100))}})
      ocrText+=`${result.data.text}\n`
    }
    return ocrText
  }
  if(['png','jpg','jpeg','webp'].includes(ext)){
    progress('Scanning image with OCR...',0)
    const result=await recognize(file,'eng',{logger:m=>{if(m.status==='recognizing text')progress(`Scanning image with OCR... ${Math.round((m.progress||0)*100)}%`,Math.round((m.progress||0)*100))}})
    return result.data.text
  }
  throw new Error('Unsupported file type')
}

function CreateView({subjects,activeId,setActiveId,onAddCards,onGenerated,onCreateSubject,onJumpFeed,onDeleteCard,onSetUnitExam,onRenameUnit,onSmartCram}) {
  const [notes,setNotes]=useState(''); const [newName,setNewName]=useState(''); const [file,setFile]=useState(null); const [generating,setGenerating]=useState(false); const [drag,setDrag]=useState(false); const [ocrStatus,setOcrStatus]=useState('')
  const [unit,setUnit]=useState('General Review')
  const [generationTypes,setGenerationTypes]=useState(['flashcard','quiz','written','concept'])
  const [generationMessage,setGenerationMessage]=useState('')
  const [question,setQuestion]=useState(''); const [answer,setAnswer]=useState(''); const [quizQuestion,setQuizQuestion]=useState(''); const [options,setOptions]=useState(['','','','']); const [correct,setCorrect]=useState(0); const [search,setSearch]=useState(''); const [attachDiagram,setAttachDiagram]=useState(true)
  const [writtenQuestion,setWrittenQuestion]=useState(''); const [writtenAnswer,setWrittenAnswer]=useState(''); const [writtenConcepts,setWrittenConcepts]=useState(''); const [writtenType,setWrittenType]=useState('short')
  const [createTab,setCreateTab]=useState('flashcard'); const [listening,setListening]=useState(false); const [voiceMessage,setVoiceMessage]=useState('')
  const targetName=activeId==='__new__'?newName:subjects.find(s=>s.id===activeId)?.name||'Study'
  const active=subjects.find(s=>s.id===activeId)
  const availableUnits=[...new Set(active?.cards.map(card=>card.topic).filter(Boolean)||[])]
  const examDate=active?.examsByTopic?.[unit]||''
  const examDays=daysUntil(examDate)
  const handleFile=async(f)=>{
    if(!f)return;setOcrStatus('');try{const text=await readUpload(f,(label)=>setOcrStatus(label));setNotes(text);setFile({name:f.name,words:text.trim()?text.trim().split(/\s+/).length:0});const heading=text.match(/^#{1,3}\s+(.+)$/m)?.[1]?.trim();const fileTopic=f.name.replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ').trim();if(heading||fileTopic)setUnit(heading||fileTopic);setOcrStatus('')}catch(e){setFile({name:`${f.name} — ${e.message}`,words:0});setOcrStatus('')}
  }
  const dictateNotes=()=>{
    const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition
    if(!SpeechRecognition){setVoiceMessage('Voice dictation is not supported in this browser.');return}
    const recognition=new SpeechRecognition();recognition.lang='en-US';recognition.continuous=true;recognition.interimResults=false
    recognition.onresult=e=>setNotes(v=>`${v}${v?' ':''}${e.results[e.results.length-1][0].transcript}`)
    recognition.onerror=()=>setVoiceMessage('Microphone unavailable. Check browser permissions.')
    recognition.onend=()=>setListening(false)
    setVoiceMessage('');setListening(true);recognition.start()
  }
  const generate=async()=>{
    if(!notes.trim()||!generationTypes.length)return
    setGenerating(true);setGenerationMessage('')
    try {
      let id=activeId
      if(id==='__new__'){if(!newName.trim())return;id=onCreateSubject(newName.trim())}
      const generated=generateDeckFromNotes(notes,targetName,unit||'General Review',generationTypes,active?.cards||[])
      if(!generated.length){setGenerationMessage('Add several distinct facts to generate this card type.');return}
      onAddCards(id,generated);onGenerated();onJumpFeed(id)
    } finally {setGenerating(false)}
  }
  const targetId=()=>activeId==='__new__'?(newName.trim()?onCreateSubject(newName.trim()):null):activeId
  const addFlash=()=>{if(!question.trim()||!answer.trim())return;const id=targetId();if(!id)return;onAddCards(id,[{id:`custom-${Date.now()}`,type:'flashcard',topic:unit||'General Review',question:question.trim(),answer:answer.trim()}]);setQuestion('');setAnswer('')}
  const addQuiz=()=>{if(!quizQuestion.trim()||options.some(o=>!o.trim()))return;const id=targetId();if(!id)return;onAddCards(id,[{id:`quiz-${Date.now()}`,type:'quiz',topic:unit||'General Review',visualDiagram:attachDiagram,question:quizQuestion.trim(),options:options.map(o=>o.trim()),correct}]);setQuizQuestion('');setOptions(['','','',''])}
  const addWritten=()=>{if(!writtenQuestion.trim()||!writtenAnswer.trim())return;const id=targetId();if(!id)return;onAddCards(id,[{id:`written-${Date.now()}`,type:'written',writtenType,topic:unit||'General Review',question:writtenQuestion.trim(),rubricAnswer:writtenAnswer.trim(),keyConcepts:writtenConcepts.split(',').map(value=>value.trim()).filter(Boolean)}]);setWrittenQuestion('');setWrittenAnswer('');setWrittenConcepts('')}
  const createTabs=[['flashcard','🃏 Flashcard'],['quiz','⚡ Quiz'],['written','✍️ Written'],['manage','📚 Manage Cards']]
  const manageUnits=[...new Set(active?.cards.map(card=>card.topic||'General Review')||[])].filter(topic=>!search||topic.toLowerCase().includes(search.toLowerCase())||active.cards.some(card=>(card.topic||'General Review')===topic&&JSON.stringify(card).toLowerCase().includes(search.toLowerCase()))).sort((a,b)=>a.localeCompare(b))
  return <div className="mx-auto max-w-5xl p-4 pb-24 md:p-6">
    <h1 className="text-2xl font-bold">Create Studio</h1><p className="mt-1 text-sm text-zinc-500">Build a deck from class materials or craft cards by hand.</p>
    <div className="mt-5 grid items-start gap-5 lg:grid-cols-12 lg:gap-6">
      <section className="rounded-[24px] border border-indigo-500/25 bg-gradient-to-br from-indigo-950/40 to-zinc-900/90 p-5 lg:col-span-7">
        <h2 className="flex items-center gap-2 font-bold"><WandSparkles size={18} className="text-indigo-400"/>AI File & Note Studio</h2>
        <label className="mt-4 block text-xs font-bold uppercase tracking-widest text-zinc-500">Target subject</label>
        <select value={activeId} onChange={event=>{const id=event.target.value;setActiveId(id);setUnit(subjects.find(subject=>subject.id===id)?.cards[0]?.topic||'General Review')}} className="mt-2 h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-sm"><option value="__new__">+ New subject...</option>{subjects.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>
        {activeId==='__new__'&&<input value={newName} onChange={e=>setNewName(e.target.value)} placeholder="New subject name" className="mt-2 h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3"/>}
        <label className="mt-3 block text-xs font-bold uppercase tracking-widest text-zinc-500">Topic / Unit</label><input list="create-unit-options" value={unit} onChange={event=>setUnit(event.target.value)} placeholder="e.g. Triangle Congruence" className="mt-1.5 h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-sm"/><datalist id="create-unit-options">{availableUnits.map(item=><option key={item} value={item}/>)}</datalist>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><label className="text-xs font-bold text-zinc-400">📅 Exam date for this unit<input aria-label="Unit exam date" type="date" value={examDate} onChange={event=>{if(activeId!=='__new__')onSetUnitExam(activeId,unit,event.target.value)}} className="ml-2 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-100"/></label>{examDays!==null&&examDays>=0&&<button type="button" onClick={()=>onSmartCram(activeId,unit)} className="rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs font-bold text-amber-200">📅 Exam in {examDays}d · Smart Cram</button>}</div>
        <fieldset className="mt-4"><legend className="text-xs font-bold uppercase tracking-widest text-zinc-400">Card Types to Generate (Select all that apply)</legend><div className="mt-2 flex flex-wrap gap-2">{[['flashcard','🃏 Flashcards'],['quiz','⚡ Rapid Quiz'],['written','✍️ Written (Short/Long)'],['concept','🧠 Visual Representation']].map(([type,label])=><label key={type} className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-2 text-xs font-bold ${generationTypes.includes(type)?'border-indigo-400/60 bg-indigo-500/15 text-indigo-200':'border-zinc-700 text-zinc-400'}`}><input type="checkbox" checked={generationTypes.includes(type)} onChange={()=>setGenerationTypes(current=>current.includes(type)?current.length>1?current.filter(value=>value!==type):current:[...current,type])} className="accent-indigo-400"/>{label}</label>)}</div></fieldset>
        <div onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={()=>setDrag(false)} onDrop={e=>{e.preventDefault();setDrag(false);handleFile(e.dataTransfer.files[0])}} className={`mt-3 rounded-2xl border border-dashed p-3 text-center ${drag?'border-indigo-400 bg-indigo-500/10':'border-zinc-700'}`}>
          <Upload className="mx-auto text-zinc-500"/><p className="mt-1 text-xs text-zinc-400">Drop PDF, DOCX, TXT, MD, or image</p>
          <label className="mt-2 inline-block cursor-pointer rounded-xl border border-zinc-700 px-3 py-1.5 text-xs font-bold">Choose file<input type="file" accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp" className="hidden" onChange={e=>handleFile(e.target.files[0])}/></label>
        </div>
        {ocrStatus&&<div className="mt-2 rounded-xl bg-indigo-500/10 px-3 py-2 text-xs font-bold text-indigo-300">{ocrStatus}</div>}
        {file&&<div className="mt-2 truncate rounded-xl bg-zinc-950 px-3 py-2 text-xs text-zinc-400">{file.name} · {file.words.toLocaleString()} words</div>}
        <div className="mt-3 flex items-center justify-between"><label className="text-xs font-bold uppercase tracking-widest text-zinc-500">Paste notes</label><button type="button" onClick={dictateNotes} className={`rounded-full border px-3 py-1.5 text-xs font-bold ${listening?'animate-pulse border-rose-500 text-rose-300':'border-zinc-700 text-zinc-300'}`}><Mic size={14} className="mr-1 inline"/>{listening?'Listening…':'🎙️ Dictate Notes'}</button></div>
        {voiceMessage&&<p className="mt-1 text-xs text-rose-300">{voiceMessage}</p>}
        <textarea value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Paste class notes, definitions, or bullet points…" className="mt-2 h-36 w-full resize-y rounded-2xl border border-zinc-800 bg-zinc-950 p-3 text-sm outline-none focus:border-indigo-500"/>
        <p className="mt-2 text-xs text-zinc-500">Generated decks progress through Easy, Medium, and Hard automatically.</p>
        {generationMessage&&<p role="status" className="mt-2 text-xs font-semibold text-amber-300">{generationMessage}</p>}
        <div className="mt-3 grid grid-cols-2 gap-2"><button onClick={()=>{setNotes('# Photosynthesis\\nPhotosynthesis converts light energy into chemical energy. Chlorophyll in chloroplasts captures light. Carbon dioxide and water are reactants; glucose and oxygen are products. Cellular respiration releases stored energy.');setUnit('Photosynthesis')}} className="min-h-10 rounded-xl border border-zinc-700 text-xs font-bold">Load Sample Notes</button><button onClick={generate} disabled={generating||!notes.trim()||!generationTypes.length||(activeId==='__new__'&&!newName.trim())} className="min-h-10 rounded-xl bg-indigo-500 text-xs font-black disabled:opacity-50">{generating?'Building…':'Generate Scroll Deck'}</button></div>
      </section>
      <section className="rounded-[24px] border border-zinc-800 bg-zinc-900/70 p-4 lg:col-span-5 sm:p-5">
        <div className="flex flex-wrap gap-1.5">{createTabs.map(([id,label])=><button key={id} onClick={()=>setCreateTab(id)} className={`rounded-full border px-2.5 py-2 text-[10px] font-bold ${createTab===id?'border-indigo-500 bg-indigo-500/20 text-indigo-200':'border-zinc-800 text-zinc-400'}`}>{label}</button>)}</div>
        {createTab!=='manage'&&<div className="mt-4 grid gap-2 sm:grid-cols-2"><label className="text-xs font-bold text-zinc-400">Topic / Unit<input list="create-unit-options" value={unit} onChange={event=>setUnit(event.target.value)} placeholder="General Review" className="mt-1 h-10 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100"/></label><label className="text-xs font-bold text-zinc-400">📅 Exam Date<input aria-label="Manual unit exam date" type="date" value={examDate} onChange={event=>{if(activeId!=='__new__')onSetUnitExam(activeId,unit,event.target.value)}} className="mt-1 h-10 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100"/></label>{examDays!==null&&examDays>=0&&<button type="button" onClick={()=>onSmartCram(activeId,unit)} className="rounded-lg border border-amber-400/30 px-2 py-1 text-left text-xs font-bold text-amber-200 sm:col-span-2">📅 Exam in {examDays}d · Start Smart Cram for {unit}</button>}</div>}
        {createTab==='flashcard'&&<div className="mt-5"><h2 className="font-bold">Manual Flashcard</h2><input value={question} onChange={e=>setQuestion(e.target.value)} placeholder="Question" className="mt-3 h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3"/><textarea value={answer} onChange={e=>setAnswer(e.target.value)} placeholder="Answer" className="mt-2 h-24 w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3"/><button onClick={addFlash} className="mt-3 h-11 w-full rounded-xl border border-cyan-500/50 text-sm font-bold text-cyan-300">Add flashcard</button></div>}
        {createTab==='quiz'&&<div className="mt-5"><h2 className="font-bold">Manual Quiz</h2><input value={quizQuestion} onChange={e=>setQuizQuestion(e.target.value)} placeholder="Question" className="mt-3 h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3"/>{options.map((option,i)=><div key={i} className="mt-2 flex gap-2"><input value={option} onChange={e=>setOptions(v=>v.map((value,j)=>j===i?e.target.value:value))} placeholder={`Option ${i+1}`} className="h-10 min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3"/><button onClick={()=>setCorrect(i)} aria-label={`Mark option ${i+1} correct`} className={`w-10 rounded-xl border ${correct===i?'border-emerald-500 bg-emerald-500 text-zinc-950':'border-zinc-800'}`}>{i+1}</button></div>)}<label className="mt-3 flex items-center gap-2 text-xs font-semibold text-zinc-300"><input type="checkbox" checked={attachDiagram} onChange={event=>setAttachDiagram(event.target.checked)} className="accent-indigo-400"/>Attach Visual Diagram</label><button onClick={addQuiz} className="mt-3 h-11 w-full rounded-xl border border-amber-500/50 text-sm font-bold text-amber-300">Add quiz</button></div>}
        {createTab==='written'&&<div className="mt-5"><h2 className="font-bold">Manual Written Question</h2><select value={writtenType} onChange={e=>setWrittenType(e.target.value)} className="mt-3 h-10 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-sm"><option value="short">Short Answer</option><option value="long">Long Answer / FRQ</option></select><textarea value={writtenQuestion} onChange={e=>setWrittenQuestion(e.target.value)} placeholder="Prompt" className="mt-2 h-20 w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3"/><textarea value={writtenAnswer} onChange={e=>setWrittenAnswer(e.target.value)} placeholder="Model answer / grading rubric" className="mt-2 h-24 w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3"/><input value={writtenConcepts} onChange={e=>setWrittenConcepts(e.target.value)} placeholder="Key concepts, comma-separated" className="mt-2 h-10 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-sm"/><button onClick={addWritten} className="mt-3 h-11 w-full rounded-xl border border-emerald-500/50 text-sm font-bold text-emerald-300">Add written question</button></div>}
        {createTab==='manage'&&<div className="mt-5"><div className="flex items-center justify-between gap-2"><h2 className="font-bold">Manage Cards</h2><button onClick={()=>window.print()} disabled={!active?.cards.length} className="rounded-xl border border-zinc-700 px-3 py-2 text-xs font-bold text-zinc-200 disabled:opacity-40">📄 Export Cheat Sheet</button></div><div className="relative mt-3"><Search className="absolute left-3 top-3 text-zinc-500" size={18}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search cards or units" className="h-10 w-full rounded-xl border border-zinc-800 bg-zinc-950 pl-10 pr-3 text-sm"/></div><div className="mt-3 max-h-80 space-y-2 overflow-y-auto">{manageUnits.map(topic=>{const cards=(active?.cards||[]).filter(card=>(card.topic||'General Review')===topic&&(!search||JSON.stringify(card).toLowerCase().includes(search.toLowerCase())||topic.toLowerCase().includes(search.toLowerCase())));return <details key={topic} className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-2"><summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-bold"><span className="min-w-0 flex-1 truncate">{topic} · {cards.length} cards</span><button type="button" onClick={event=>{event.preventDefault();event.stopPropagation();const renamed=window.prompt('Rename unit',topic)?.trim();if(renamed)onRenameUnit(activeId,topic,renamed)}} className="rounded-lg border border-zinc-700 px-2 py-1 text-[10px] text-indigo-200">Rename unit</button></summary><div className="mt-2 space-y-1.5">{cards.map(card=><div key={card.id} className="flex items-center gap-2 rounded-lg border border-zinc-800 p-2"><span className="min-w-0 flex-1 truncate text-xs">{card.question||card.title}</span><button onClick={()=>onDeleteCard(activeId,card.id)} aria-label="Delete card" className="text-rose-400"><X size={17}/></button></div>)}</div></details>})}{!manageUnits.length&&<p className="p-3 text-xs text-zinc-500">No units or cards match your search.</p>}</div>{active&&<div className="print-only"><h1>{active.name} — ScrollStudy Cheat Sheet</h1><p>Review these prompts and key ideas before your next study session.</p>{active.cards.map((card,index)=><article key={card.id}><h2>{index+1}. {card.question||card.title}</h2>{card.type==='flashcard'&&<p><strong>Answer:</strong> {card.answer}</p>}{card.type==='quiz'&&<><ol>{card.options.map(option=><li key={option}>{option}</li>)}</ol><p><strong>Correct answer:</strong> {card.options[card.correct]}</p></>}{card.type==='written'&&<><p><strong>Model answer:</strong> {card.rubricAnswer}</p><p><strong>Key concepts:</strong> {(card.keyConcepts||[]).join(', ')}</p></>}{card.type==='concept'&&<ul>{card.bullets.map(bullet=><li key={bullet}>{bullet}</li>)}</ul>}</article>)}</div>}</div>}
      </section>
    </div>
  </div>
}

function TestMode({subject,topics,onClose,onXp,onMissed,onBossResult}) {
  const [count,setCount]=useState(5)
  const [questionType,setQuestionType]=useState('all')
  const [difficulty,setDifficulty]=useState('Medium')
  const [unit,setUnit]=useState('all')
  const [started,setStarted]=useState(false)
  const [answers,setAnswers]=useState({})
  const [graded,setGraded]=useState({})
  const [seconds,setSeconds]=useState(300)
  const [finished,setFinished]=useState(false)
  const [grading,setGrading]=useState(false)
  const [gradingError,setGradingError]=useState('')
  const awarded=useRef(false)
  const gradingRef=useRef(false)
  const secondsRef=useRef(seconds)
  const submitRef=useRef(null)
  const questionPool=useMemo(()=>{
    return subject.cards.filter(card=>(questionType==='all'?['quiz','written'].includes(card.type):card.type===questionType)&&(unit==='all'||card.topic===unit))
  },[subject.cards,questionType,unit])
  const writtenPool=useMemo(()=>questionPool.filter(card=>card.type==='written'),[questionPool])
  const questions=useMemo(()=>{
    if(!questionPool.length)return []
    const list=Array.from({length:count},(_,i)=>questionPool[i%questionPool.length])
    const finalWritten=writtenPool.find(card=>card.writtenType==='long')||writtenPool[0]
    if(finalWritten)list[list.length-1]=finalWritten
    return list.map(card=>card.type==='quiz'
      ?scaleQuizForDifficulty(card,difficulty,subject.name)
      :card.type==='written'?scaleWrittenForDifficulty(card,difficulty,subject.name):card)
  },[questionPool,writtenPool,count,difficulty,subject.name])
  const bossIndex=questions.length-1
  const perQuestionXP=difficulty==='Very Easy'||difficulty==='Easy'?10:difficulty==='Medium'?20:difficulty==='Hard'?35:50
  const secondsPerQuestion={'Very Easy':100,Easy:80,Medium:60,Hard:45,'Extremely Hard':30}[difficulty]
  const requestQuit=()=>{if(window.confirm('Quit this Test Mode run and return to the Feed? Your current answers will be lost.'))onClose()}
  const submit=async()=>{
    if(gradingRef.current||awarded.current)return
    gradingRef.current=true
    setGrading(true)
    setGradingError('')
    try {
      const writtenGrades={}
      for(const [index,card] of questions.entries()){
        if(card.type==='written')writtenGrades[index]=await gradeWrittenAnswer(answers[index]||'',card.rubricAnswer,card.keyConcepts,card.writtenType)
      }
      setGraded(writtenGrades)
      const questionScores=questions.map((card,index)=>card.type==='written'
        ?writtenGrades[index]?.score||0
        :answers[index]===card.correct?100:0)
      const earned=questions.reduce((sum,card,index)=>{
        const points=card.type==='written'
          ?writtenGrades[index]?.xp||0
          :answers[index]===card.correct?perQuestionXP:0
        return sum+(index===bossIndex?points*2:points)
      },0)
      awarded.current=true
      onXp(earned)
      const bossScore=questionScores[bossIndex]||0
      if(bossScore>=85)onBossResult()
      setFinished(true)
    } catch {
      setGradingError('Written responses could not be graded. Please submit again.')
      gradingRef.current=false
    } finally {setGrading(false)}
  }
  useEffect(()=>{submitRef.current=submit})
  useEffect(()=>{secondsRef.current=seconds},[seconds])
  useEffect(()=>{
    if(!started||finished)return
    const timer=setInterval(()=>{
      if(secondsRef.current<=1){
        clearInterval(timer)
        setSeconds(0)
        submitRef.current?.()
      }else setSeconds(value=>value-1)
    },1000)
    return()=>clearInterval(timer)
  },[started,finished])
  const questionScores=questions.map((card,index)=>finished
    ?card.type==='written'?graded[index]?.score||0:answers[index]===card.correct?100:0
    :0)
  const accuracy=questions.length?Math.round(questionScores.reduce((sum,score)=>sum+score,0)/questions.length):0
  const grade=accuracy>=97?'A+':accuracy>=93?'A':accuracy>=90?'A-':accuracy>=87?'B+':accuracy>=83?'B':accuracy>=80?'B-':accuracy>=77?'C+':accuracy>=73?'C':accuracy>=70?'C-':accuracy>=60?'D':'F'
  const missed=questions.filter((card,index)=>card.type==='written'?((graded[index]?.score||0)<85):answers[index]!==card.correct)
  const xpEarned=questions.reduce((sum,card,index)=>{
    const points=card.type==='written'?graded[index]?.xp||0:answers[index]===card.correct?perQuestionXP:0
    return sum+(index===bossIndex?points*2:points)
  },0)
  if(!started)return <div className="fixed inset-0 z-[80] overflow-y-auto bg-zinc-950 p-5"><section className="mx-auto mt-8 max-w-lg rounded-[28px] border border-zinc-800 bg-zinc-900 p-6"><div className="flex justify-between"><h2 className="text-xl font-bold">⚔️ Test Mode Setup</h2><button onClick={onClose} aria-label="Close test setup"><X/></button></div><p className="mt-2 text-sm text-zinc-400">{subject.name}</p><label className="mt-5 block text-xs font-bold text-zinc-400">Difficulty</label><select aria-label="Test difficulty" value={difficulty} onChange={event=>setDifficulty(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm">{DIFFICULTIES.map(level=><option key={level}>{level}</option>)}</select><label className="mt-4 block text-xs font-bold text-zinc-400">Unit / Topic</label><select aria-label="Test topic" value={unit} onChange={event=>setUnit(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm"><option value="all">All Topics</option>{topics.map(topic=><option key={topic}>{topic}</option>)}</select><label className="mt-4 block text-xs font-bold text-zinc-400">Question types</label><select value={questionType} onChange={e=>setQuestionType(e.target.value)} className="mt-2 h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm"><option value="all">All Mix (Written Final Boss)</option><option value="quiz">Rapid Quiz only</option><option value="written">Written only</option></select><p className="mt-4 text-xs font-bold text-zinc-400">Question count</p><div className="mt-2 grid grid-cols-3 gap-2">{[5,10,15].map(number=><button key={number} onClick={()=>setCount(number)} className={`h-12 rounded-xl border font-bold ${count===number?'border-indigo-500 bg-indigo-500 text-white':'border-zinc-700'}`}>{number}</button>)}</div>{!questionPool.length&&<p className="mt-3 text-xs text-amber-300">No cards match the selected question type or topic.</p>}<button disabled={!questionPool.length} onClick={()=>{setSeconds(count*secondsPerQuestion);setStarted(true)}} className="mt-5 h-12 w-full rounded-2xl bg-amber-400 font-black text-zinc-950 disabled:opacity-50">Start {count} · {secondsPerQuestion}s each</button></section></div>
  if(finished)return <div className="fixed inset-0 z-[80] overflow-y-auto bg-zinc-950 p-5"><section className="mx-auto mt-10 max-w-lg rounded-[28px] border border-amber-400/40 bg-zinc-900 p-6 text-center"><p className="text-xs font-bold uppercase tracking-widest text-amber-400">Score Report</p><div className="mt-3 text-7xl font-black text-amber-400">{grade}</div><p className="mt-2 text-xl font-bold">{accuracy}% accuracy</p><p className="mt-1 text-emerald-400">+{xpEarned} XP</p><p className="mt-2 text-xs text-zinc-400">{Object.keys(graded).length} written response{Object.keys(graded).length===1?'':'s'} AI-graded</p><div className="mt-5 grid grid-cols-2 gap-2"><button onClick={()=>onMissed(missed.map(card=>card.id))} disabled={!missed.length} className="h-11 rounded-xl bg-indigo-500 font-bold disabled:opacity-50">Review Missed</button><button onClick={onClose} className="h-11 rounded-xl border border-zinc-700 font-bold">Close</button></div></section></div>
  return <div className="fixed inset-0 z-[80] overflow-y-auto bg-zinc-950 p-4"><div className="mx-auto max-w-2xl"><div className="sticky top-0 z-10 bg-zinc-950 py-3"><div className="flex items-center justify-between gap-3"><div className="flex flex-1 justify-between text-sm font-bold"><span>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</span><span>{Object.keys(answers).length}/{questions.length}</span><span className="text-zinc-400">{difficulty}</span></div><button onClick={requestQuit} className="rounded-full border border-rose-500/40 px-3 py-1.5 text-xs font-black text-rose-300">✕ Quit</button></div><div className="mt-2 h-2 rounded-full bg-zinc-800"><div className="h-full rounded-full bg-amber-400" style={{width:`${questions.length?Object.keys(answers).length/questions.length*100:0}%`}}/></div></div>{questions.map((card,index)=><section key={`${card.id}-${index}`} className={`mt-4 rounded-[24px] border p-5 ${index===bossIndex?'border-amber-400 bg-amber-500/10 shadow-[0_0_30px_rgba(245,158,11,.15)]':'border-zinc-800 bg-zinc-900'}`}>{index===bossIndex&&<p className="mb-2 text-xs font-black uppercase tracking-widest text-amber-400">⚔️ Boss Question · Double XP</p>}<p className="text-xs font-bold uppercase tracking-widest text-zinc-500">{card.type==='written'?(card.writtenType==='long'?'Long Answer / FRQ':'Written Answer'):'Rapid Quiz'}{card.hint&&<span className="ml-2 rounded-full bg-cyan-500/15 px-2 py-1 text-cyan-200">{card.hint}</span>}</p>{card.type==='quiz'&&card.visualDiagram!==false&&<VisualDiagram topic={subject.name} title={`${card.topic} ${card.question}`} cardId={card.id} stemData={card.stemData} stemKind={card.stemKind}/>}<p className="mt-2 font-bold">{index+1}. {card.question}</p>  {card.type==='written'&&card.stemKind&&<VisualDiagram topic={card.topic} title={card.question} cardId={card.id} stemData={card.stemData} stemKind={card.stemKind}/>}{card.type==='written'?<textarea value={answers[index]||''} onChange={e=>setAnswers(v=>({...v,[index]:e.target.value}))} placeholder="Compose your response. It will be graded after submission." className="mt-4 min-h-28 w-full rounded-xl border border-zinc-700 bg-zinc-950 p-3 text-sm leading-relaxed"/>:<div className="mt-4 grid gap-2">{card.options.map((option,j)=><button key={`${j}-${option}`} onClick={()=>setAnswers(value=>({...value,[index]:j}))} className={`min-h-12 rounded-xl border px-3 text-left ${answers[index]===j?'border-indigo-400 bg-indigo-500/20':'border-zinc-700'}`}>{option}</button>)}</div>}</section>)}{gradingError&&<p role="alert" className="mt-3 text-sm text-rose-300">{gradingError}</p>}<button onClick={submit} disabled={grading} className="my-5 h-12 w-full rounded-2xl bg-emerald-500 font-black text-zinc-950 disabled:opacity-60">{grading?'Grading responses…':'Submit Exam'}</button></div></div>
}

function BlitzMode({subject,bestScore,onBestScore,onClose}) {
  const [difficulty,setDifficulty]=useState('Medium')
  const [unit,setUnit]=useState('all')
  const topics=useMemo(()=>[...new Set(subject.cards.map(card=>card.topic).filter(Boolean))].sort((a,b)=>a.localeCompare(b)),[subject.cards])
  const questions=useMemo(()=>{
    const cards=subject.cards.filter(card=>card.type==='quiz'&&(unit==='all'||card.topic===unit))
    return cards.map(card=>scaleQuizForDifficulty(card,difficulty,subject.name))
  },[subject.cards,subject.name,unit,difficulty])
  const [started,setStarted]=useState(false)
  const [finished,setFinished]=useState(false)
  const [seconds,setSeconds]=useState(120)
  const duration={'Very Easy':150,Easy:135,Medium:120,Hard:90,'Extremely Hard':60}[difficulty]
  const [score,setScore]=useState(0)
  const [combo,setCombo]=useState(0)
  const [index,setIndex]=useState(0)
  const [feedback,setFeedback]=useState(null)
  const secondsRef=useRef(seconds)
  const lockedRef=useRef(false)
  const nextTimerRef=useRef(null)
  useEffect(()=>{secondsRef.current=seconds},[seconds])
  useEffect(()=>{
    if(!started||finished)return
    const timer=setInterval(()=>{
      if(secondsRef.current<=1){clearInterval(timer);setSeconds(0);setFinished(true)}
      else setSeconds(value=>value-1)
    },1000)
    return()=>clearInterval(timer)
  },[started,finished])
  useEffect(()=>()=>clearTimeout(nextTimerRef.current),[])
  const choose=(choice)=>{
    if(lockedRef.current||finished)return
    lockedRef.current=true
    const card=questions[index%questions.length]
    const correct=choice===card.correct
    const nextCombo=correct?combo+1:0
    setFeedback(correct?'Correct! +3s':'Miss! -2s')
    setCombo(nextCombo)
    const nextSeconds=Math.max(0,seconds+(correct?3:-2))
    setSeconds(nextSeconds)
    if(correct){
      const points=Math.round((100+nextCombo*25)*({ 'Very Easy':0.75,Easy:0.9,Medium:1,Hard:1.25,'Extremely Hard':1.5 }[difficulty]||1))
      const nextScore=score+points
      setScore(nextScore)
      if(nextScore>bestScore)onBestScore(subject.id,nextScore)
    }
    if(nextSeconds===0){setFinished(true);return}
    nextTimerRef.current=setTimeout(()=>{
      setIndex(value=>(value+1)%questions.length)
      setFeedback(null)
      lockedRef.current=false
    },420)
  }
  const card=questions[index%Math.max(questions.length,1)]
  const requestQuit=()=>{if(window.confirm('Quit this Blitz run and return to the Feed? Your current score will not be saved as a completed run.'))onClose()}
  return <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-zinc-950/95 p-4 backdrop-blur"><section className="w-full max-w-2xl rounded-[28px] border border-rose-400/30 bg-zinc-900 p-5 shadow-[0_0_60px_rgba(244,63,94,.12)] sm:p-8">
    <div className="flex items-center justify-between"><div><p className="text-xs font-black uppercase tracking-widest text-rose-300">⚡ 2-Min Cram Blitz</p><p className="mt-1 text-sm text-zinc-400">{subject.name}</p></div>{started&&!finished?<button onClick={requestQuit} className="rounded-full border border-rose-500/40 px-3 py-1.5 text-xs font-black text-rose-300">✕ Quit</button>:<button onClick={onClose} aria-label="Close Blitz" className="rounded-full border border-zinc-700 p-2"><X/></button>}</div>
    {!started?<div className="py-6"><div className="text-center"><p className="text-5xl">⏱️</p><h2 className="mt-4 text-3xl font-black">Ready to sprint?</h2><p className="mt-2 text-sm text-zinc-400">Correct answers add 3 seconds and combo points; misses cost 2 seconds.</p><p className="mt-3 font-bold text-amber-300">Personal best · {bestScore.toLocaleString()}</p></div><div className="mx-auto mt-5 grid max-w-md gap-3 text-left"><label className="text-xs font-bold text-zinc-400">Difficulty<select aria-label="Blitz difficulty" value={difficulty} onChange={event=>setDifficulty(event.target.value)} className="mt-1.5 h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm">{DIFFICULTIES.map(level=><option key={level}>{level}</option>)}</select></label><label className="text-xs font-bold text-zinc-400">Unit / Topic<select aria-label="Blitz topic" value={unit} onChange={event=>setUnit(event.target.value)} className="mt-1.5 h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm"><option value="all">All Topics</option>{topics.map(topic=><option key={topic}>{topic}</option>)}</select></label></div>{questions.length===0&&<p className="mt-3 text-center text-sm text-rose-300">No Rapid Quiz cards match this topic.</p>}<div className="text-center"><button disabled={!questions.length} onClick={()=>{setSeconds(duration);setStarted(true)}} className="mt-6 h-12 rounded-2xl bg-rose-500 px-8 font-black text-white disabled:opacity-50">Start {duration}-second run</button></div></div>
      :finished?<div className="py-8 text-center"><p className="text-5xl">{score>=bestScore?'🏆':'⚡'}</p><h2 className="mt-4 text-3xl font-black">Sprint complete</h2><p className="mt-2 text-5xl font-black text-rose-300">{score.toLocaleString()}</p><p className="mt-2 text-sm text-zinc-400">Personal best · {bestScore.toLocaleString()}</p><button onClick={onClose} className="mt-6 h-12 rounded-2xl border border-zinc-700 px-8 font-bold">Back to Feed</button></div>
        :<><div className="mt-5 flex items-center justify-between"><p className="text-4xl font-black tabular-nums text-rose-300">{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</p><div className="text-right"><p className="text-xs font-bold uppercase text-zinc-500">Score · {difficulty}</p><p className="text-2xl font-black text-amber-300">{score.toLocaleString()}</p><p className="text-xs font-bold text-emerald-300">{combo}x combo</p></div></div><div className="mt-5 rounded-2xl border border-zinc-700 bg-zinc-950 p-5"><p className="text-xs font-bold uppercase tracking-widest text-amber-300">Rapid fire · {index+1} · {card.topic}{card.hint&&<span className="ml-2 rounded-full bg-cyan-500/15 px-2 py-1 text-cyan-200">{card.hint}</span>}</p><VisualDiagram topic={subject.name} title={`${card.topic} ${card.question}`} cardId={card.id} stemData={card.stemData} stemKind={card.stemKind}/><h2 className="mt-3 text-xl font-bold leading-snug sm:text-2xl">{card.question}</h2><div className="mt-4 grid gap-2">{card.options.map((option,choice)=><button key={`${choice}-${option}`} disabled={Boolean(feedback)} onClick={()=>choose(choice)} className={`min-h-12 rounded-xl border px-4 text-left text-base font-semibold ${feedback&&choice===card.correct?'border-emerald-400 bg-emerald-500/20':feedback&&choice!==card.correct?'border-zinc-800 text-zinc-500':'border-zinc-700 hover:border-rose-400'}`}>{option}</button>)}</div></div><p aria-live="polite" className="mt-3 min-h-6 text-center font-black text-amber-300">{feedback||'Answer quickly to keep your clock alive!'}</p></>}
  </section></div>
}

const RARITY_REWARDS={
  Common:{xp:50,theme:null},
  Rare:{xp:150,theme:'Emerald Matrix'},
  Epic:{xp:300,theme:'Cyber Rose'},
  Legendary:{xp:500,theme:'Solar Gold'},
}

function StudyHeatmap({stats}) {
  const dates=recentDayKeys(30)
  const history=stats.xpHistory||Object.fromEntries((stats.activityDates||[]).map((date,index)=>[date,stats.activity?.[index]||0]))
  const values=dates.map(date=>history[date]||0)
  const maximum=Math.max(...values,1)
  const offset=new Date(`${dates[0]}T12:00:00`).getDay()
  const cells=[...Array(offset).fill(null),...dates]
  const intensity=value=>value===0?'#27272a':value/maximum>.75?'#6ee7b7':value/maximum>.5?'#34d399':value/maximum>.25?'#059669':'#065f46'
  return <section className="mt-5 rounded-[24px] border border-zinc-800 bg-zinc-900 p-5"><h2 className="font-bold">30-Day Study Heatmap</h2><p className="mt-1 text-xs text-zinc-500">Daily XP activity · hover a square for details</p><div className="mt-4 flex gap-2"><div className="grid grid-rows-7 gap-1 text-[9px] leading-3 text-zinc-500">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day=><span key={day}>{day}</span>)}</div><div className="grid grid-flow-col grid-rows-7 gap-1">{cells.map((date,index)=>date?<span key={date} title={`${date} · ${history[date]||0} XP`} aria-label={`${date}: ${history[date]||0} XP`} className="h-3 w-3 rounded-[3px] transition-shadow" style={{backgroundColor:intensity(history[date]||0),boxShadow:(history[date]||0)?`0 0 7px ${intensity(history[date])}66`:undefined}}/>:<span key={`pad-${index}`} className="h-3 w-3"/>)}</div></div></section>
}

function achievementData(subjects,stats,xp) {
  const activity=stats.activity||defaultActivity
  const quizAttempts=subjects.flatMap(subject=>subject.cards.filter(card=>card.type==='quiz')).reduce((sum,card)=>sum+(stats[card.id]?.attempts||0),0)
  const badges=[
    ['First Steps','Complete your first card',stats.completedCount||0,1,'Common'],
    ['Quiz Starter','Answer 5 quiz questions',quizAttempts,5,'Common'],
    ['Combo Master','Answer 5 quizzes in a row',stats.bestCombo||0,5,'Rare'],
    ['Note Alchemist','Generate 3 note decks',stats.generatedDecks||0,3,'Common'],
    ['Century Club','Earn 100 XP',xp,100,'Rare'],
    ['Boss Slayer','Beat a Test Mode Boss Question',stats.bossWins||0,1,'Legendary'],
    ['Subject Hopper','Study 3 different subjects',(stats.studiedSubjects||[]).length,3,'Common'],
    ['Visual Explorer','Tap 5 diagram hotspots',stats.visualTaps||0,5,'Rare'],
    ['Redemption Arc','Clear 3 redemption cards',stats.redemptionWins||0,3,'Epic'],
    ['Seven-Day Spark','Study on 7 days',activity.filter(value=>value>0).length,7,'Epic'],
  ]
  return badges.map(([name,description,value,target,rarity])=>({
    name,description,value,target,rarity,...RARITY_REWARDS[rarity],unlocked:value>=target,
  }))
}

function StatsView({subjects,stats,xp,_streak,onPracticeWeak}) {
  const scoreFor=card=>stats[card.id]?.confidence??(stats[card.id]?.bestScore!==undefined?stats[card.id].bestScore:stats[card.id]?.attempts?stats[card.id].correct/stats[card.id].attempts*100:0)
  const scores=subjects.map(subject=>{const units=[...new Set(subject.cards.map(card=>card.topic||'General Review'))].map(topic=>{const cards=subject.cards.filter(card=>(card.topic||'General Review')===topic);return{topic,cards,mastery:cards.length?Math.round(cards.reduce((sum,card)=>sum+scoreFor(card),0)/cards.length):0}});return{subject,units,right:subject.cards.length?Math.round(units.reduce((sum,unit)=>sum+unit.mastery*unit.cards.length,0)/subject.cards.length):0}})
  const dates=recentDayKeys()
  const storedDates=stats.activityDates||dates
  const xpByDate=new Map(storedDates.map((date,index)=>[date,stats.activity?.[index]||0]))
  const activity=dates.map(date=>xpByDate.get(date)||0)
  const badges=achievementData(subjects,stats,xp)
  const weak=[...subjects.flatMap(s=>s.cards.map(c=>({subject:s.name,subjectId:s.id,card:c,score:stats[c.id]?.confidence!==undefined?stats[c.id].confidence/100:stats[c.id]?.bestScore!==undefined?stats[c.id].bestScore/100:stats[c.id]?.attempts?stats[c.id].correct/stats[c.id].attempts:stats[c.id]?.reviewAgain?0:1})))].filter(x=>x.score<.5 || (stats[x.card.id]?.reviewAgain||0)>0).sort((a,b)=>a.score-b.score).slice(0,5)
  return <div className="mx-auto max-w-4xl p-4 pb-24 md:p-6">
    <h1 className="text-2xl font-bold">Your stats</h1>
    <div className="mt-5 grid gap-4 md:grid-cols-2">
      <section className="rounded-[24px] border border-zinc-800 bg-zinc-900 p-5"><h2 className="font-bold">Subject & Unit Mastery</h2>{scores.map(item=><div key={item.subject.id} className="mt-4"><div className="flex justify-between text-sm"><span>{item.subject.name}</span><b>{item.right}%</b></div><div className="mt-2 h-2 rounded-full bg-zinc-800"><div className="h-full rounded-full bg-indigo-500" style={{width:`${item.right}%`}}/></div><details className="mt-2 rounded-lg border border-zinc-800 bg-zinc-950/60 p-2"><summary className="cursor-pointer text-xs font-bold text-zinc-400">View unit mastery ({item.units.length})</summary>{item.units.map(unit=><div key={unit.topic} className="mt-3"><div className="flex justify-between gap-2 text-xs"><span className="truncate">{unit.topic}</span><b className="text-cyan-200">{unit.mastery}%</b></div><div className="mt-1 h-1.5 rounded-full bg-zinc-800"><div className="h-full rounded-full bg-cyan-400" style={{width:`${unit.mastery}%`}}/></div></div>)}</details></div>)}</section>
      <section className="rounded-[24px] border border-zinc-800 bg-zinc-900 p-5"><h2 className="font-bold">7-Day XP Activity</h2><div className="mt-5 flex h-36 items-end gap-2">{activity.map((value,index)=><div key={dates[index]} className="flex h-full flex-1 flex-col items-center justify-end gap-2"><div className="flex w-full flex-1 items-end"><div aria-label={`${weekdayLabel(dates[index])}: ${value} XP`} className="w-full rounded-t bg-amber-400 transition-all" style={{height:`${Math.max(5,Math.min(100,value/Math.max(...activity,1)*100))}%`}} title={`${weekdayLabel(dates[index])} · ${value} XP`}/></div><span className="text-[10px] text-zinc-500">{weekdayLabel(dates[index])}</span></div>)}</div></section>
    </div>
    <StudyHeatmap stats={stats}/>
    <section className="mt-5"><h2 className="font-bold">Achievements <span className="text-zinc-500">({badges.filter(badge=>badge.unlocked).length}/10)</span></h2><div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{badges.map(badge=><div key={badge.name} className={`rounded-2xl border p-4 ${badge.unlocked?'border-amber-500/40 bg-amber-500/10 shadow-[0_0_22px_rgba(245,158,11,.08)]':'border-zinc-800 bg-zinc-900'}`}><div className="flex items-center justify-between"><Award className={badge.unlocked?'text-amber-400':'text-zinc-600'}/><span className={`text-[9px] font-black uppercase ${badge.rarity==='Legendary'?'text-amber-300':badge.rarity==='Epic'?'text-rose-300':badge.rarity==='Rare'?'text-emerald-300':'text-zinc-400'}`}>{badge.rarity}</span></div><p className="mt-3 text-sm font-bold">{badge.name}</p><p className="mt-1 min-h-8 text-[10px] leading-relaxed text-zinc-500">{badge.description}</p><p className="mt-2 text-[10px] font-bold text-amber-300">{badge.xp} XP reward{badge.theme?` · ${badge.theme}`:''}</p><p className="mt-1 text-[10px] text-zinc-400">{Math.min(badge.value,badge.target)}/{badge.target}</p><div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-800"><div className={`h-full rounded-full ${badge.unlocked?'bg-amber-400':'bg-indigo-500'}`} style={{width:`${Math.min(100,badge.value/badge.target*100)}%`}}/></div></div>)}</div></section>
    <section className="mt-5 rounded-[24px] border border-zinc-800 bg-zinc-900 p-5"><h2 className="font-bold">Weak Topics to Review</h2>{weak.length?weak.map(item=><div key={item.card.id} className="mt-3 flex items-center rounded-xl border border-zinc-800 p-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{item.card.question||item.card.title}</p><p className="text-xs text-zinc-500">{item.subject}</p></div><b className="text-rose-400">{Math.round(item.score*100)}%</b></div>):<p className="mt-3 text-sm text-zinc-500">No weak cards yet — keep practicing!</p>}<button onClick={()=>onPracticeWeak(weak.map(item=>item.card.id))} disabled={!weak.length} className="mt-4 h-11 w-full rounded-2xl bg-indigo-500 font-bold disabled:opacity-50">Practice Weak Cards</button></section>
  </div>
}

export default function App() {
  const saved=useMemo(()=>loadState(),[])
  const [subjects,setSubjects]=useState(migrateSubjects(saved?.subjects))
  const [activeId,setActiveId]=useState(saved?.activeId&&subjects.some(s=>s.id===saved.activeId)?saved.activeId:subjects[0]?.id||'__new__')
  const [xp,setXp]=useState(saved?.xp??0); const [streak,setStreak]=useState(saved?.streak??0); const [tab,setTab]=useState('feed'); const [tutorCard,setTutorCard]=useState(null)
  const [muted,setMuted]=useState(saved?.muted||false); const [manage,setManage]=useState(false); const [stats,setStats]=useState(saved?.stats||freshStats()); const [combo,setCombo]=useState(0); const [practiceIds,setPracticeIds]=useState(null); const [levelNotice,setLevelNotice]=useState(false); const [difficulty,setDifficulty]=useState('Medium'); const [testMode,setTestMode]=useState(false); const [blitzOpen,setBlitzOpen]=useState(false)
  const [filter,setFilter]=useState('all'); const [topicFilter,setTopicFilter]=useState('all'); const [redemptionQueue,setRedemptionQueue]=useState(saved?.redemptionQueue||[]); const [xpPop,setXpPop]=useState(null); const [chestOpen,setChestOpen]=useState(false)
  const [unlockedThemes,setUnlockedThemes]=useState(saved?.unlockedThemes||['Electric Indigo']); const [theme,setTheme]=useState(saved?.theme||'Electric Indigo'); const [hotspots,setHotspots]=useState(saved?.hotspots||[])
  const [backdrop,setBackdrop]=useState(BACKDROPS[saved?.backdrop]?saved.backdrop:'Obsidian Charcoal')
  const [ambientMode,setAmbientMode]=useState('off'); const [ambientVolume,setAmbientVolume]=useState(saved?.ambientVolume??0.18); const [audioError,setAudioError]=useState('')
  const [shareData,setShareData]=useState(null); const [whatsNewOpen,setWhatsNewOpen]=useState(!saved?.seenV2); const [seenV2,setSeenV2]=useState(Boolean(saved?.seenV2))
  const completedRef=useRef(stats.completedCount||0)
  const claimedBadgesRef=useRef(new Set(saved?.stats?.claimedBadges||[]))
  useEffect(()=>localStorage.setItem(STORAGE_KEY,JSON.stringify({subjects,activeId,xp,streak,muted,stats,redemptionQueue,unlockedThemes,theme,hotspots,backdrop,ambientVolume,topicFilter,seenV2})),[subjects,activeId,xp,streak,muted,stats,redemptionQueue,unlockedThemes,theme,hotspots,backdrop,ambientVolume,topicFilter,seenV2])
  useEffect(()=>()=>stopAmbientNoise(),[])
  useEffect(()=>{
    const newlyEarned=achievementData(subjects,stats,xp).filter(badge=>badge.unlocked&&!claimedBadgesRef.current.has(badge.name))
    if(!newlyEarned.length)return
    newlyEarned.forEach(badge=>claimedBadgesRef.current.add(badge.name))
    const rewardXP=newlyEarned.reduce((sum,badge)=>sum+badge.xp,0)
    setStats(current=>({...addXpActivity(current,rewardXP),claimedBadges:[...new Set([...(current.claimedBadges||[]),...newlyEarned.map(badge=>badge.name)])]}))
    setXp(current=>current+rewardXP)
    const themes=newlyEarned.map(badge=>badge.theme).filter(Boolean)
    if(themes.length)setUnlockedThemes(current=>[...new Set([...current,...themes])])
  },[subjects,stats,xp])
  useEffect(()=>{
    const encoded=new URLSearchParams(location.search).get('deck')
    if(!encoded)return
    const importDeck=async()=>{
      try{
        const shared=await decodeSharePayload(encoded)
        if(typeof shared?.id!=='string'||typeof shared?.name!=='string'||!Array.isArray(shared.cards))return
        const importedId=`shared-${shared.id}`
        // oxlint-disable-next-line react/set-state-in-effect
        setSubjects(current=>current.some(s=>s.id===importedId)?current:[...current,{...shared,id:importedId}])
        setActiveId(importedId)
        const url=new URL(location.href);url.searchParams.delete('deck');history.replaceState({},'',url)
      }catch{/* Ignore invalid shared deck links. */}
    }
    importDeck()
  },[])
  useEffect(()=>{
    const handler=e=>{
      if(tab!=='feed'||tutorCard)return
      if(e.code==='Space'){e.preventDefault();document.querySelector('.snap-start button[aria-label="Flip flashcard"]')?.click()}
      if(e.key==='ArrowDown')document.querySelector('[data-feed]')?.scrollBy({top:500,behavior:'smooth'})
      if(e.key==='ArrowUp')document.querySelector('[data-feed]')?.scrollBy({top:-500,behavior:'smooth'})
      if(/^[1-5]$/.test(e.key)&&[...document.querySelectorAll('.confidence-rating')].some(element=>{const bounds=element.getBoundingClientRect();return bounds.bottom>0&&bounds.top<innerHeight}))return
      if(/^[1-4]$/.test(e.key)){const visible=[...document.querySelectorAll('[data-feed] article')].find(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.top<innerHeight})||document.querySelector('[data-feed] article');visible?.querySelectorAll('button')[Number(e.key)-1]?.click()}
    };window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler)
  },[tab,tutorCard])
  const activeSubject=useMemo(()=>subjects.find(s=>s.id===activeId)||subjects[0]||{id:'',name:'No subject selected',cards:[]},[subjects,activeId])
  const activeTopics=useMemo(()=>[...new Set(activeSubject.cards.map(card=>card.topic).filter(Boolean))].sort((a,b)=>a.localeCompare(b)),[activeSubject])
  const feedEntries=useMemo(()=>{
    const entries=[]
    const decks=practiceIds?subjects:(activeSubject.id?[activeSubject]:[])
    decks.forEach(subject=>{
      const cards=practiceIds?subject.cards.filter(c=>practiceIds.includes(c.id)):subject.cards
      cards.forEach((card,index)=>{
        const originalIndex=subject.cards.indexOf(card)
        entries.push({card,key:card.id,subjectId:subject.id,subjectName:subject.name,redemption:false})
        redemptionQueue.filter(r=>r.subjectId===subject.id&&r.afterIndex===(practiceIds?originalIndex:index)).forEach(r=>entries.push({card,key:r.queueId,subjectId:subject.id,subjectName:subject.name,redemption:r.redemption!==false,queueId:r.queueId}))
      })
      redemptionQueue.filter(r=>r.subjectId===subject.id&&r.afterIndex>=subject.cards.length&&(practiceIds?practiceIds.includes(r.cardId):true)).forEach(r=>{
        const card=subject.cards.find(item=>item.id===r.cardId)
        if(card)entries.push({card,key:r.queueId,subjectId:subject.id,subjectName:subject.name,redemption:r.redemption!==false,queueId:r.queueId})
      })
    })
    return entries.filter(entry=>(filter==='all'||entry.card.type===filter)&&(topicFilter==='all'||entry.card.topic===topicFilter))
  },[activeSubject,subjects,practiceIds,redemptionQueue,filter,topicFilter])
  const createSubject=name=>{const id=`${name.toLowerCase().replace(/[^a-z0-9]+/g,'-')}-${Date.now()}`;setSubjects(v=>[...v,{id,name,accent:'#6366f1',cards:[]}]);setActiveId(id);setTopicFilter('all');return id}
  const addSubject=()=>{const name=prompt('Subject name')?.trim();if(name)createSubject(name)}
  const renameSubject=s=>{const name=prompt('Rename subject',s.name)?.trim();if(name)setSubjects(v=>v.map(x=>x.id===s.id?{...x,name}:x))}
  const deleteSubject=s=>{if(subjects.length===1)return alert('Keep at least one subject.');if(confirm(`Delete ${s.name}?`)){const rest=subjects.filter(x=>x.id!==s.id);setSubjects(rest);if(activeId===s.id)setActiveId(rest[0].id)}}
  const addCards=(id,cards)=>setSubjects(v=>v.map(s=>s.id===id?{...s,cards:[...s.cards,...cards.map(card=>({...card,topic:card.topic?.trim()||'General Review'}))]}:s))
  const rerollCardNumbers=(subjectId,card)=>setSubjects(current=>current.map(subject=>subject.id===subjectId?{...subject,cards:subject.cards.map(existing=>existing.id===card.id?{...rerollStemCard(existing),id:existing.id}:existing)}:subject))
  const setUnitExam=(id,unit,date)=>setSubjects(v=>v.map(subject=>subject.id===id?{...subject,examsByTopic:{...(subject.examsByTopic||{}),[unit]:date}}:subject))
  const renameUnit=(id,oldUnit,newUnit)=>setSubjects(v=>v.map(subject=>{
    if(subject.id!==id)return subject
    const examsByTopic={...(subject.examsByTopic||{})}
    if(examsByTopic[oldUnit]){examsByTopic[newUnit]=examsByTopic[oldUnit];delete examsByTopic[oldUnit]}
    return {...subject,cards:subject.cards.map(card=>card.topic===oldUnit?{...card,topic:newUnit}:card),examsByTopic}
  }))
  const startSmartCram=(id,unit)=>{
    const subject=subjects.find(item=>item.id===id)
    if(!subject)return
    const matching=subject.cards.filter(card=>card.topic===unit)
    const weak=matching.filter(card=>(stats[card.id]?.confidence??0)<60).map(card=>card.id)
    setActiveId(id)
    setPracticeIds(weak.length?weak:matching.map(card=>card.id))
    setFilter('all')
    setTopicFilter('all')
    setTab('feed')
  }
  const deleteCard=(id,cardId)=>setSubjects(v=>v.map(s=>s.id===id?{...s,cards:s.cards.filter(c=>c.id!==cardId)}:s))
  const activityDates=recentDayKeys()
  const changeAmbientMode=async mode=>{
    setAudioError('')
    if(mode==='off'){stopAmbientNoise();setAmbientMode('off');return}
    try {
      await startAmbientNoise(mode,ambientVolume)
      setAmbientMode(mode)
    } catch(error) {
      setAmbientMode('off')
      setAudioError(error instanceof Error?error.message:'Ambient audio could not start.')
    }
  }
  const changeAmbientVolume=value=>{
    setAmbientVolume(value)
    updateAmbientVolume(value)
  }
  const earnXp=amount=>{
    setXp(v=>{const next=v+amount;if(Math.floor(next/100)>Math.floor(v/100)){setLevelNotice(true);setTimeout(()=>setLevelNotice(false),1800)}return next})
    const popup={id:Date.now()+Math.random(),amount}
    setXpPop(popup);setTimeout(()=>setXpPop(current=>current?.id===popup.id?null:current),1100)
    setStats(s=>addXpActivity(s,amount,activityDates))
  }
  const queueCard=(subjectId,cardId,delay=3,redemption=true)=>{
    const index=subjects.find(s=>s.id===subjectId)?.cards.findIndex(c=>c.id===cardId)??0
    setRedemptionQueue(q=>[...q,{queueId:`review-${Date.now()}-${Math.random()}`,subjectId,cardId,afterIndex:index+delay,redemption}])
  }
  const queueRedemption=(subjectId,cardId)=>queueCard(subjectId,cardId,3,true)
  const rateFlashcard=(card,rating,subjectId=activeSubject.id)=>{
    const confidence=rating*20
    setStats(current=>{
      const prior=current[card.id]||{attempts:0,correct:0}
      return {...current,[card.id]:{...prior,confidence,rating,mastered:rating===5,reviewAgain:(prior.reviewAgain||0)+(rating<=2?1:0),attempts:(prior.attempts||0)+1,correct:(prior.correct||0)+(rating>=4?1:0)},studiedSubjects:[...new Set([...(current.studiedSubjects||[]),subjectId])]}
    })
    if(rating<=2){
      queueCard(subjectId,card.id,2+Math.floor(Math.random()*4),true)
    }else if(rating<=4)queueCard(subjectId,card.id,rating===3?6:8,false)
    else setRedemptionQueue(queue=>queue.filter(entry=>entry.subjectId!==subjectId||entry.cardId!==card.id))
  }
  const recordResult=(cardId,correct,redemption=false,subjectId=activeSubject.id)=>{
    const nextCombo=correct?combo+1:0
    setCombo(nextCombo)
    setStats(s=>{const prior=s[cardId]||{attempts:0,correct:0};return{...s,[cardId]:{attempts:prior.attempts+1,correct:prior.correct+(correct?1:0)},bestCombo:Math.max(s.bestCombo||0,nextCombo),studiedSubjects:[...new Set([...(s.studiedSubjects||[]),subjectId])]}})
    if(!correct)queueRedemption(subjectId,cardId)
    else if(redemption)setStats(s=>({...s,redemptionWins:(s.redemptionWins||0)+1}))
  }
  const recordWrittenResult=(card,grade,firstSubmission=true,subjectId=activeSubject.id)=>{
    const correct=grade.score>=85
    const nextCombo=firstSubmission?(correct?combo+1:0):combo
    if(firstSubmission)setCombo(nextCombo)
    setStats(current=>{
      const prior=current[card.id]||{attempts:0,correct:0}
      return{...current,[card.id]:{...prior,attempts:prior.attempts+1,correct:prior.correct+(correct?1:0),bestScore:Math.max(prior.bestScore||0,grade.score)},bestCombo:Math.max(current.bestCombo||0,nextCombo),studiedSubjects:[...new Set([...(current.studiedSubjects||[]),subjectId])]}
    })
    if(!correct)queueRedemption(subjectId,card.id)
    else setRedemptionQueue(queue=>queue.filter(entry=>entry.subjectId!==subjectId||entry.cardId!==card.id))
  }
  const completeCard=entry=>{
    if(entry?.queueId)setRedemptionQueue(q=>q.filter(item=>item.queueId!==entry.queueId))
    const next=++completedRef.current
    setStats(s=>({...s,completedCount:next,studiedSubjects:[...new Set([...(s.studiedSubjects||[]),entry?.subjectId||activeSubject.id])]}))
    if(next%10===0){
      const available=Object.keys(THEMES).filter(name=>!unlockedThemes.includes(name))
      if(available.length)setUnlockedThemes(current=>[...current,available[0]])
      setChestOpen(true)
      earnXp(50)
    }
  }
  const awardHotspot=(cardId,label)=>{
    const id=`${cardId}:${label}`
    if(hotspots.includes(id))return
    setHotspots(v=>[...v,id]);setStats(s=>({...s,visualTaps:(s.visualTaps||0)+1}));earnXp(5)
  }
  const shareDeck=async(subject=activeSubject)=>{
    if(!subject?.id)return
    setShareData({subject,url:'',loading:true,error:''})
    try {
      const encoded=await encodeSharePayload(subject)
      const url=new URL(location.href);url.searchParams.set('deck',encoded)
      setShareData({subject,url:url.toString(),loading:false,error:''})
    } catch(error) {
      setShareData({subject,url:'',loading:false,error:error instanceof Error?`Could not prepare this deck for sharing: ${error.message}`:'Could not prepare this deck for sharing.'})
    }
  }
  const createSyncCode=async()=>`SS2:${await encodeSharePayload({version:2,subjects,activeId,xp,streak,muted,stats,redemptionQueue,unlockedThemes,theme,hotspots,backdrop,ambientVolume,topicFilter})}`
  const importSyncCode=async code=>{
    if(!code)throw new Error('Paste a sync code first.')
    const data=await decodeSharePayload(code.startsWith('SS2:')?code.slice(4):code)
    if(data?.version!==2||!Array.isArray(data.subjects)||!data.subjects.every(subject=>typeof subject?.id==='string'&&typeof subject?.name==='string'&&Array.isArray(subject.cards)))throw new Error('This is not a valid ScrollStudy v2 sync code.')
    const importedSubjects=migrateSubjects(data.subjects)
    setSubjects(importedSubjects)
    setActiveId(importedSubjects.some(subject=>subject.id===data.activeId)?data.activeId:importedSubjects[0]?.id||'__new__')
    setXp(Number.isFinite(data.xp)?Math.max(0,data.xp):0)
    setStreak(Number.isFinite(data.streak)?Math.max(0,data.streak):0)
    setMuted(Boolean(data.muted))
    setStats(data.stats&&typeof data.stats==='object'?data.stats:freshStats())
    setRedemptionQueue(Array.isArray(data.redemptionQueue)?data.redemptionQueue:[])
    setUnlockedThemes(Array.isArray(data.unlockedThemes)?data.unlockedThemes:['Electric Indigo'])
    setTheme(THEMES[data.theme]?data.theme:'Electric Indigo')
    setHotspots(Array.isArray(data.hotspots)?data.hotspots:[])
    setBackdrop(BACKDROPS[data.backdrop]?data.backdrop:'Obsidian Charcoal')
    setAmbientVolume(Number.isFinite(data.ambientVolume)?data.ambientVolume:0.18)
    setTopicFilter(typeof data.topicFilter==='string'?data.topicFilter:'all')
    claimedBadgesRef.current=new Set(data.stats?.claimedBadges||[])
    completedRef.current=data.stats?.completedCount||0
    setTab('feed')
  }
  const saveBlitzBest=(subjectId,score)=>setStats(current=>({...current,blitzBest:{...(current.blitzBest||{}),[subjectId]:Math.max(current.blitzBest?.[subjectId]||0,score)}}))
  const resetProgress=fullWipe=>{
    setXp(0)
    setStreak(0)
    setStats(freshStats())
    setRedemptionQueue([])
    setUnlockedThemes(['Electric Indigo'])
    setTheme('Electric Indigo')
    setHotspots([])
    setPracticeIds(null)
    setCombo(0)
    setTestMode(false)
    setBlitzOpen(false)
    setChestOpen(false)
    setManage(false)
    setTab(fullWipe?'create':'feed')
    completedRef.current=0
    claimedBadgesRef.current=new Set()
    stopAmbientNoise()
    setAmbientMode('off')
    setAudioError('')
    if(fullWipe){
      setSubjects([])
      setActiveId('__new__')
      setMuted(false)
      setBackdrop('Obsidian Charcoal')
      setAmbientVolume(0.18)
    }
  }
  const nav=[["feed",LayoutGrid,"Feed"],["create",Plus,"Create"],["stats",UserRound,"Stats"]]
  const dailyXp=stats.activityDates?.[6]===activityDates[6]?stats.activity?.[6]||0:0
  const activeBackdrop=BACKDROPS[backdrop]
  return (
    <main data-scrollstudy-app style={{'--theme-accent':THEMES[theme]||THEMES['Electric Indigo'],'--app-page':activeBackdrop.page,'--app-surface':activeBackdrop.surface,'--app-border':activeBackdrop.border,backgroundColor:activeBackdrop.page}} className={`min-h-[100dvh] overflow-x-clip text-zinc-100 md:flex ${combo>=5?'fever-mode':''}`}>
      <aside className="hidden w-56 shrink-0 border-r border-zinc-800 bg-zinc-950 p-5 md:block">
        <div className="flex items-center gap-2"><div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500"><LayoutGrid size={18}/></div><b>ScrollStudy</b></div>
        <nav className="mt-8 space-y-2">{nav.map(([id,Icon,label])=><button key={id} onClick={()=>setTab(id)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-bold ${tab===id?'bg-indigo-500 text-white':'text-zinc-400 hover:bg-zinc-900'}`}><Icon size={19}/>{label}</button>)}</nav>
      </aside>
      <div className="min-w-0 flex-1">
        <Header subjects={subjects} activeId={activeId} setActiveId={id=>{setActiveId(id);setPracticeIds(null);setTopicFilter('all')}} xp={xp} streak={streak} muted={muted} setMuted={setMuted} manage={()=>setManage(true)} difficulty={difficulty} setDifficulty={setDifficulty} onTest={()=>setTestMode(true)} onBlitz={()=>setBlitzOpen(true)} onShare={shareDeck} onReset={resetProgress} tab={tab} filter={filter} setFilter={setFilter} topicFilter={topicFilter} setTopicFilter={setTopicFilter} topics={activeTopics} dailyXp={dailyXp} dailyGoal={100} theme={theme} setTheme={setTheme} unlockedThemes={unlockedThemes} backdrop={backdrop} setBackdrop={setBackdrop} ambientMode={ambientMode} onAmbientChange={changeAmbientMode} ambientVolume={ambientVolume} onAmbientVolumeChange={changeAmbientVolume} audioError={audioError} onVersion={()=>setWhatsNewOpen(true)} onCreateSync={createSyncCode} onImportSync={importSyncCode}/>
        {xp===0&&(stats.completedCount||0)===0&&tab==='feed'&&<p className="mx-auto mt-3 max-w-5xl rounded-2xl border border-indigo-400/20 bg-indigo-500/5 px-4 py-3 text-sm text-indigo-100">Welcome to ScrollStudy v2.0! Your progress starts at 0 XP. Customize your classes with <button onClick={()=>setManage(true)} className="font-bold underline decoration-indigo-400 underline-offset-2">+ Manage</button>, then explore your decks.</p>}
        {tab==='feed'&&<div className="relative"><div data-feed className="mx-auto h-[calc(100dvh-205px)] max-w-5xl snap-y snap-mandatory overflow-y-scroll scroll-smooth sm:h-[calc(100dvh-185px)] md:h-[calc(100dvh-112px)]">{feedEntries.length?feedEntries.map(entry=>entry.card.type==='flashcard'?<Flashcard key={entry.key} card={entry.card} subjectName={entry.subjectName} redemption={entry.redemption} onXp={earnXp} onRate={(card,rating)=>rateFlashcard(card,rating,entry.subjectId)} onReroll={card=>rerollCardNumbers(entry.subjectId,card)} onComplete={()=>completeCard(entry)} muted={muted} fever={combo>=5}/>:entry.card.type==='quiz'?<QuizCard key={entry.key} card={entry.card} subjectName={entry.subjectName} redemption={entry.redemption} onXp={earnXp} onResult={(id,correct)=>recordResult(id,correct,entry.redemption,entry.subjectId)} onComplete={()=>completeCard(entry)} onHotspot={awardHotspot} onReroll={card=>rerollCardNumbers(entry.subjectId,card)} muted={muted} fever={combo>=5}/>:entry.card.type==='written'?<WrittenCard key={entry.key} card={entry.card} onXp={earnXp} onReroll={card=>rerollCardNumbers(entry.subjectId,card)} fever={combo>=5} onGrade={(card,grade,firstSubmission)=>recordWrittenResult(card,grade,firstSubmission,entry.subjectId)} onComplete={()=>completeCard(entry)}/>:<ConceptCard key={entry.key} card={entry.card} subjectName={entry.subjectName} onTutor={card=>setTutorCard({...card,_subjectName:entry.subjectName})} onHotspot={awardHotspot} onReroll={card=>rerollCardNumbers(entry.subjectId,card)}/>):<div className="flex h-full items-center justify-center text-zinc-500">No cards in this view.</div>}</div><div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-zinc-700/70 bg-zinc-950/75 px-3 py-1 text-[10px] text-zinc-500">Swipe / Scroll for next card ↓</div></div>}
        {tab==='create'&&<CreateView subjects={subjects} activeId={activeId} setActiveId={setActiveId} onAddCards={addCards} onGenerated={()=>setStats(s=>({...s,generatedDecks:(s.generatedDecks||0)+1}))} onCreateSubject={createSubject} onJumpFeed={id=>{setActiveId(id);setTab('feed')}} onDeleteCard={deleteCard} onSetUnitExam={setUnitExam} onRenameUnit={renameUnit} onSmartCram={startSmartCram}/>}
        {tab==='stats'&&<StatsView subjects={subjects} stats={stats} xp={xp} streak={streak} onPracticeWeak={ids=>{setPracticeIds(ids);setFilter('all');setTab('feed')}}/>}
      </div>
      {combo>=2&&tab==='feed'&&<div className={`fixed right-4 top-28 z-30 rounded-full px-3 py-2 text-xs font-black ${combo>=5?'bg-rose-500 text-white':'bg-amber-400 text-zinc-950'}`}>{combo>=5?'🔥 FEVER MODE (2x XP)':`${combo}x Combo!`}</div>}
      {levelNotice&&<div className="fixed inset-0 z-[70] pointer-events-none flex items-center justify-center"><div className="celebrate rounded-2xl bg-indigo-500 px-6 py-4 text-xl font-black">Level Up!</div></div>}
      {xpPop&&<div key={xpPop.id} className="xp-pop fixed right-5 top-28 z-[75] rounded-full bg-amber-400 px-4 py-2 text-sm font-black text-zinc-950">+{xpPop.amount} XP{[0,1,2,3,4].map(particle=><span key={particle} className={`xp-particle xp-particle-${particle}`}/>)}</div>}
      {combo>=5&&tab==='feed'&&<div aria-hidden="true" className="fever-frame pointer-events-none fixed inset-0 z-[65]"/>}
      {chestOpen&&<ChestCelebration unlocked={unlockedThemes} theme={theme} onTheme={setTheme} onClose={()=>setChestOpen(false)}/>}
      <nav className="fixed bottom-0 left-0 right-0 z-40 flex h-[70px] items-center justify-around border-t border-zinc-800 bg-zinc-950/95 md:hidden">{nav.map(([id,Icon,label])=><button key={id} onClick={()=>setTab(id)} className={`flex w-20 flex-col items-center gap-1 text-[10px] font-bold ${tab===id?'text-indigo-400':'text-zinc-500'}`}><Icon size={21}/>{label}</button>)}</nav>
      {manage&&<div className="fixed inset-0 z-[60] bg-black/70 p-5" onClick={()=>setManage(false)}><section onClick={e=>e.stopPropagation()} className="mx-auto mt-16 max-w-lg rounded-[28px] border border-zinc-800 bg-zinc-950 p-5"><div className="flex justify-between"><h2 className="font-bold">Manage subjects</h2><button onClick={()=>setManage(false)}>Close</button></div><div className="mt-4 max-h-72 space-y-2 overflow-y-auto">{subjects.map(s=><div key={s.id} className="flex items-center rounded-xl border border-zinc-800 p-3"><span className="min-w-0 flex-1">{s.name}</span><button onClick={()=>shareDeck(s)} className="px-2 text-emerald-300"><Share2 size={16}/></button><button onClick={()=>renameSubject(s)} className="px-2 text-indigo-300">Rename</button><button onClick={()=>deleteSubject(s)} className="text-rose-400">Delete</button></div>)}</div><button onClick={addSubject} className="mt-4 h-11 w-full rounded-2xl bg-indigo-500 font-bold">Add subject</button></section></div>}
      <TutorDrawer key={tutorCard?.id||'closed-tutor'} card={tutorCard} subjectName={tutorCard?._subjectName||activeSubject?.name||'Study'} onHotspot={awardHotspot} onClose={()=>setTutorCard(null)}/>
      {testMode&&<TestMode subject={activeSubject} topics={activeTopics} onClose={()=>setTestMode(false)} onXp={earnXp} onBossResult={()=>setStats(s=>({...s,bossWins:(s.bossWins||0)+1}))} onMissed={ids=>{setPracticeIds(ids);setFilter('all');setTopicFilter('all');setTestMode(false);setTab('feed')}}/>}
      {blitzOpen&&<BlitzMode subject={activeSubject} bestScore={stats.blitzBest?.[activeSubject.id]||0} onBestScore={saveBlitzBest} onClose={()=>setBlitzOpen(false)}/>}
      {shareData&&<ShareDeckModal subject={shareData.subject} url={shareData.url} loading={shareData.loading} error={shareData.error} onClose={()=>setShareData(null)}/>}
      {whatsNewOpen&&<WhatsNewModal onClose={()=>{setWhatsNewOpen(false);setSeenV2(true)}}/>}
    </main>
  )
}
