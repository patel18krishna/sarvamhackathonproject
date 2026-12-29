// The words around the two questions, in the language the user picked for them.
// The rest of the app is in English.
const PLACE = "frostjar.language"; // a choice for this device, not part of the account
export const LANGUAGES = { en: "English", hi: "हिन्दी" };

let chosen = null;
try { chosen = localStorage.getItem(PLACE); } catch { /* blocked storage: ask each time */ }
let now = LANGUAGES[chosen] ? chosen : navigator.language?.startsWith("hi") ? "hi" : "en";

export const language = () => now;
export function setLanguage(next) {
  now = next;
  try { localStorage.setItem(PLACE, next); } catch { /* only for this visit then */ }
}

const WORDS = {
  en: {
    title: "Two quick questions",
    thinking: "Sarvam 105B is thinking of two questions.",
    ours: ["What was going on when you saw this ad?", "What would you use it for, and what do you use today?"],
    bySarvam: "No right answers, and one is enough. Questions written by Sarvam 105B for this item.",
    byUs: "No right answers, and one is enough. These are our own questions, not from Sarvam.",
    hear: "Hear the questions",
    speak: "Speak", stop: "Stop", listening: "Listening…",
    written: "Written by Sarvam Saaras from your voice. Edit anything that looks off.",
    missed: "We did not catch that. Try again or type.",
    recordings: "Recordings are sent to Sarvam Saaras to be written down. We do not keep them.",
    needOne: "A few words for either question is enough.",
    unfinished: "Your spoken answer is not finished. Stop the recording, or give it a moment.",
    submit: "See what pulled me",
    skip: "Skip and pick the trigger myself",
    reading: "Sarvam Prism is reading your answers.",
    who: "Who is behind this?",
    meet: (name) => `Meet ${name}`,
    percent: (percent, name) => `Sarvam Prism read your answers: ${percent}% ${name}.`,
    picked: "You picked this one.",
    keep: "Into the freezer",
    calendar: "Add the 48-hour reminder to my calendar",
    another: "Feels wrong? Pick another",
    closest: "Which one feels closest?",
    reminder: "Two days on, how does it feel? Both answers are good ones.",
    hearThis: "Hear this",
    loading: "Loading…", readBy: "Read aloud by Sarvam Bulbul.",
  },
  hi: {
    title: "दो छोटे सवाल",
    thinking: "Sarvam 105B दो सवाल सोच रहा है।",
    ours: ["यह विज्ञापन देखते समय क्या चल रहा था?", "यह किस काम आएगा, और अभी आप क्या इस्तेमाल करते हैं?"],
    bySarvam: "कोई जवाब ग़लत नहीं, और एक जवाब काफ़ी है। ये सवाल Sarvam 105B ने इसी चीज़ के लिए लिखे हैं।",
    byUs: "कोई जवाब ग़लत नहीं, और एक जवाब काफ़ी है। ये सवाल हमारे अपने हैं, Sarvam के नहीं।",
    hear: "सवाल सुनें",
    speak: "बोलें", stop: "रोकें", listening: "सुन रहे हैं…",
    written: "Sarvam Saaras ने आपकी आवाज़ से लिखा। कुछ ग़लत लगे तो ठीक कर दें।",
    missed: "ठीक से सुनाई नहीं दिया। फिर से बोलें या लिखें।",
    recordings: "रिकॉर्डिंग लिखने के लिए Sarvam Saaras को भेजी जाती है। हम उसे नहीं रखते।",
    needOne: "किसी एक सवाल के लिए कुछ शब्द काफ़ी हैं।",
    unfinished: "आपका बोला हुआ जवाब अभी पूरा नहीं हुआ। रिकॉर्डिंग रोकें या थोड़ा रुकें।",
    submit: "देखें, किसने खींचा",
    skip: "छोड़ें और ख़ुद चुनें",
    reading: "Sarvam Prism आपके जवाब पढ़ रहा है।",
    who: "इसके पीछे कौन है?",
    meet: (name) => `मिलिए ${name} से`,
    percent: (percent, name) => `Sarvam Prism ने आपके जवाब पढ़े: ${percent}% ${name}।`,
    picked: "यह आपने चुना।",
    keep: "फ़्रीज़र में रखें",
    calendar: "48 घंटे का रिमाइंडर कैलेंडर में जोड़ें",
    another: "सही नहीं लगा? दूसरा चुनें",
    closest: "कौन सबसे क़रीब लगता है?",
    reminder: "दो दिन हो गए। अब कैसा लग रहा है? दोनों जवाब सही हैं।",
    hearThis: "इसे सुनें",
    loading: "ला रहे हैं…", readBy: "Sarvam Bulbul की आवाज़।",
  },
};
export const words = () => WORDS[now];

const HINDI_GUIDE = {
  siren: { pull: "छूट और जल्दबाज़ी", line: "“सिर्फ़ आज!” विज्ञापन की घड़ी तेज़ चलती है। आपकी घड़ी धीमी चल सकती है।" },
  echo: { pull: "बार-बार आता विज्ञापन", line: "किसी चीज़ को बार-बार देखना, उसे चाहने जैसा लग सकता है।" },
  fog: { pull: "मूड, बोरियत, तनाव", line: "जब दिन फीका लगे, तो पार्सल धूप जैसा लग सकता है।" },
  compass: { pull: "असली ज़रूरत", line: "यह सच में काम की चीज़ लगती है। दो दिन में आराम से तुलना करके चुनें।" },
};
/** A character's words in the chosen language. Names stay the same in both. */
export const inWords = (trigger, english) => (now === "hi" ? { ...english, ...HINDI_GUIDE[trigger] } : english);
