import { Row } from './common/db';
import { webUrl } from './common/settings';
import { rupees } from './common/util';

/** The languages a shop can write to its customers in. */
export const LANGS = ['en', 'hi', 'mr', 'gu', 'bn', 'ta', 'te', 'kn', 'ml', 'pa', 'or'] as const;
export type Lang = (typeof LANGS)[number];

/**
 * `gave` and `got` are for customers. `paid` and `took` say the same two things to a supplier.
 * `owe`, `clear` and `back` say where the account stands now.
 */
type Words = Record<'hello' | 'due' | 'gave' | 'got' | 'paid' | 'took' | 'owe' | 'clear' | 'back' | 'see' | 'pay' | 'bill' | 'billPaid' | 'billLeft', string>;
const WORDS: Record<Lang, Words> = {
  en: {
    hello: 'Hello {name},', due: 'your balance of {amount} at {shop} is due.', gave: '{shop} wrote {amount} on your account on {day}.', got: '{shop} got {amount} from you on {day}.',
    paid: '{shop} paid you {amount} on {day}.', took: '{shop} added {amount} to your account on {day}.', owe: 'You now have {amount} to pay.', clear: 'Nothing is left to pay.', back: '{shop} has {amount} to pay you.',
    see: 'See the details here: {link}', pay: 'See the details and pay by UPI here: {link}', bill: 'bill {number} from {shop} of {day} is {amount}.', billPaid: 'It is fully paid. Thank you.', billLeft: '{left} is left to pay.',
  },
  hi: {
    hello: 'नमस्ते {name},', due: '{shop} में आपका {amount} बाकी है।', gave: '{shop} ने {day} को आपके खाते में {amount} उधार लिखा है।', got: '{shop} को {day} को आपसे {amount} मिले।',
    paid: '{shop} ने {day} को आपको {amount} दिए।', took: '{shop} ने {day} को आपके खाते में {amount} जमा किए।', owe: 'अब आपको {amount} देने हैं।', clear: 'अब कुछ बाकी नहीं है।', back: '{shop} को आपको {amount} देने हैं।',
    see: 'पूरा हिसाब यहाँ देखें: {link}', pay: 'पूरा हिसाब देखें और UPI से पैसे दें: {link}', bill: '{shop} का बिल {number}, {day}: {amount}।', billPaid: 'पूरा पैसा मिल गया। धन्यवाद।', billLeft: '{left} बाकी है।',
  },
  mr: {
    hello: 'नमस्कार {name},', due: '{shop} मध्ये तुमचे {amount} बाकी आहेत.', gave: '{shop} ने {day} रोजी तुमच्या खात्यावर {amount} उधार लिहिले आहेत.', got: '{shop} ला {day} रोजी तुमच्याकडून {amount} मिळाले.',
    paid: '{shop} ने {day} रोजी तुम्हाला {amount} दिले.', took: '{shop} ने {day} रोजी तुमच्या खात्यात {amount} जमा केले.', owe: 'आता तुम्हाला {amount} द्यायचे आहेत.', clear: 'आता काहीही बाकी नाही.', back: '{shop} ला तुम्हाला {amount} द्यायचे आहेत.',
    see: 'पूर्ण हिशोब इथे पाहा: {link}', pay: 'पूर्ण हिशोब पाहा आणि UPI ने पैसे द्या: {link}', bill: '{shop} चे बिल {number}, {day}: {amount}.', billPaid: 'पूर्ण पैसे मिळाले. धन्यवाद.', billLeft: '{left} बाकी आहेत.',
  },
  gu: {
    hello: 'નમસ્તે {name},', due: '{shop} માં તમારા {amount} બાકી છે.', gave: '{shop} એ {day} ના રોજ તમારા ખાતામાં {amount} ઉધાર લખ્યા છે.', got: '{shop} ને {day} ના રોજ તમારી પાસેથી {amount} મળ્યા.',
    paid: '{shop} એ {day} ના રોજ તમને {amount} આપ્યા.', took: '{shop} એ {day} ના રોજ તમારા ખાતામાં {amount} જમા કર્યા.', owe: 'હવે તમારે {amount} આપવાના છે.', clear: 'હવે કંઈ બાકી નથી.', back: '{shop} એ તમને {amount} આપવાના છે.',
    see: 'પૂરો હિસાબ અહીં જુઓ: {link}', pay: 'પૂરો હિસાબ જુઓ અને UPI થી પૈસા આપો: {link}', bill: '{shop} નું બિલ {number}, {day}: {amount}.', billPaid: 'પૂરા પૈસા મળી ગયા. આભાર.', billLeft: '{left} બાકી છે.',
  },
  bn: {
    hello: 'নমস্কার {name},', due: '{shop}-এ আপনার {amount} বাকি আছে।', gave: '{shop} {day} তারিখে আপনার খাতায় {amount} বাকি লিখেছে।', got: '{shop} {day} তারিখে আপনার কাছ থেকে {amount} পেয়েছে।',
    paid: '{shop} {day} তারিখে আপনাকে {amount} দিয়েছে।', took: '{shop} {day} তারিখে আপনার খাতায় {amount} জমা করেছে।', owe: 'এখন আপনার {amount} দেওয়া বাকি।', clear: 'এখন আর কিছু বাকি নেই।', back: '{shop} আপনাকে {amount} দেবে।',
    see: 'পুরো হিসাব এখানে দেখুন: {link}', pay: 'পুরো হিসাব দেখুন আর UPI দিয়ে টাকা দিন: {link}', bill: '{shop}-এর বিল {number}, {day}: {amount}।', billPaid: 'পুরো টাকা পাওয়া গেছে। ধন্যবাদ।', billLeft: '{left} বাকি আছে।',
  },
  ta: {
    hello: 'வணக்கம் {name},', due: '{shop} கடையில் உங்கள் பாக்கி {amount}.', gave: '{shop} {day} அன்று உங்கள் கணக்கில் {amount} கடன் எழுதியுள்ளது.', got: '{shop} {day} அன்று உங்களிடமிருந்து {amount} பெற்றது.',
    paid: '{shop} {day} அன்று உங்களுக்கு {amount} கொடுத்தது.', took: '{shop} {day} அன்று உங்கள் கணக்கில் {amount} வரவு வைத்தது.', owe: 'இப்போது நீங்கள் தர வேண்டியது {amount}.', clear: 'இப்போது பாக்கி எதுவும் இல்லை.', back: '{shop} உங்களுக்குத் தர வேண்டியது {amount}.',
    see: 'முழு கணக்கை இங்கே பாருங்கள்: {link}', pay: 'முழு கணக்கைப் பார்த்து UPI மூலம் பணம் செலுத்துங்கள்: {link}', bill: '{shop} பில் {number}, {day}: {amount}.', billPaid: 'முழுப் பணமும் கிடைத்தது. நன்றி.', billLeft: 'பாக்கி {left}.',
  },
  te: {
    hello: 'నమస్తే {name},', due: '{shop} లో మీ బాకీ {amount}.', gave: '{shop} {day} న మీ ఖాతాలో {amount} అప్పు రాసింది.', got: '{shop} కు {day} న మీ నుండి {amount} అందింది.',
    paid: '{shop} {day} న మీకు {amount} ఇచ్చింది.', took: '{shop} {day} న మీ ఖాతాలో {amount} జమ చేసింది.', owe: 'ఇప్పుడు మీరు ఇవ్వాల్సింది {amount}.', clear: 'ఇప్పుడు బాకీ ఏమీ లేదు.', back: '{shop} మీకు ఇవ్వాల్సింది {amount}.',
    see: 'పూర్తి లెక్క ఇక్కడ చూడండి: {link}', pay: 'పూర్తి లెక్క చూసి UPI ద్వారా డబ్బు చెల్లించండి: {link}', bill: '{shop} బిల్లు {number}, {day}: {amount}.', billPaid: 'మొత్తం డబ్బు అందింది. ధన్యవాదాలు.', billLeft: 'బాకీ {left}.',
  },
  kn: {
    hello: 'ನಮಸ್ಕಾರ {name},', due: '{shop} ನಲ್ಲಿ ನಿಮ್ಮ ಬಾಕಿ {amount}.', gave: '{shop} {day} ರಂದು ನಿಮ್ಮ ಖಾತೆಯಲ್ಲಿ {amount} ಸಾಲ ಬರೆದಿದೆ.', got: '{shop} ಗೆ {day} ರಂದು ನಿಮ್ಮಿಂದ {amount} ಬಂದಿದೆ.',
    paid: '{shop} {day} ರಂದು ನಿಮಗೆ {amount} ಕೊಟ್ಟಿದೆ.', took: '{shop} {day} ರಂದು ನಿಮ್ಮ ಖಾತೆಗೆ {amount} ಜಮಾ ಮಾಡಿದೆ.', owe: 'ಈಗ ನೀವು ಕೊಡಬೇಕಾದದ್ದು {amount}.', clear: 'ಈಗ ಏನೂ ಬಾಕಿ ಇಲ್ಲ.', back: '{shop} ನಿಮಗೆ ಕೊಡಬೇಕಾದದ್ದು {amount}.',
    see: 'ಪೂರ್ಣ ಲೆಕ್ಕ ಇಲ್ಲಿ ನೋಡಿ: {link}', pay: 'ಪೂರ್ಣ ಲೆಕ್ಕ ನೋಡಿ UPI ಮೂಲಕ ಹಣ ಕೊಡಿ: {link}', bill: '{shop} ಬಿಲ್ {number}, {day}: {amount}.', billPaid: 'ಪೂರ್ಣ ಹಣ ಬಂದಿದೆ. ಧನ್ಯವಾದಗಳು.', billLeft: 'ಬಾಕಿ {left}.',
  },
  ml: {
    hello: 'നമസ്കാരം {name},', due: '{shop} കടയിൽ നിങ്ങളുടെ ബാക്കി {amount}.', gave: '{shop} {day}-ന് നിങ്ങളുടെ കണക്കിൽ {amount} കടം എഴുതി.', got: '{shop}-ന് {day}-ന് നിങ്ങളിൽ നിന്ന് {amount} കിട്ടി.',
    paid: '{shop} {day}-ന് നിങ്ങൾക്ക് {amount} തന്നു.', took: '{shop} {day}-ന് നിങ്ങളുടെ കണക്കിൽ {amount} വരവ് വച്ചു.', owe: 'ഇപ്പോൾ നിങ്ങൾ തരാനുള്ളത് {amount}.', clear: 'ഇപ്പോൾ ബാക്കി ഒന്നുമില്ല.', back: '{shop} നിങ്ങൾക്ക് തരാനുള്ളത് {amount}.',
    see: 'മുഴുവൻ കണക്ക് ഇവിടെ കാണുക: {link}', pay: 'മുഴുവൻ കണക്ക് കണ്ട് UPI വഴി പണം അടയ്ക്കുക: {link}', bill: '{shop} ബിൽ {number}, {day}: {amount}.', billPaid: 'മുഴുവൻ പണവും കിട്ടി. നന്ദി.', billLeft: 'ബാക്കി {left}.',
  },
  pa: {
    hello: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ {name},', due: '{shop} ਵਿੱਚ ਤੁਹਾਡਾ {amount} ਬਾਕੀ ਹੈ।', gave: '{shop} ਨੇ {day} ਨੂੰ ਤੁਹਾਡੇ ਖਾਤੇ ਵਿੱਚ {amount} ਉਧਾਰ ਲਿਖਿਆ ਹੈ।', got: '{shop} ਨੂੰ {day} ਨੂੰ ਤੁਹਾਡੇ ਤੋਂ {amount} ਮਿਲੇ।',
    paid: '{shop} ਨੇ {day} ਨੂੰ ਤੁਹਾਨੂੰ {amount} ਦਿੱਤੇ।', took: '{shop} ਨੇ {day} ਨੂੰ ਤੁਹਾਡੇ ਖਾਤੇ ਵਿੱਚ {amount} ਜਮ੍ਹਾਂ ਕੀਤੇ।', owe: 'ਹੁਣ ਤੁਸੀਂ {amount} ਦੇਣੇ ਹਨ।', clear: 'ਹੁਣ ਕੁਝ ਬਾਕੀ ਨਹੀਂ ਹੈ।', back: '{shop} ਨੇ ਤੁਹਾਨੂੰ {amount} ਦੇਣੇ ਹਨ।',
    see: 'ਪੂਰਾ ਹਿਸਾਬ ਇੱਥੇ ਦੇਖੋ: {link}', pay: 'ਪੂਰਾ ਹਿਸਾਬ ਦੇਖੋ ਅਤੇ UPI ਨਾਲ ਪੈਸੇ ਦਿਓ: {link}', bill: '{shop} ਦਾ ਬਿੱਲ {number}, {day}: {amount}।', billPaid: 'ਪੂਰੇ ਪੈਸੇ ਮਿਲ ਗਏ। ਧੰਨਵਾਦ।', billLeft: '{left} ਬਾਕੀ ਹੈ।',
  },
  or: {
    hello: 'ନମସ୍କାର {name},', due: '{shop} ରେ ଆପଣଙ୍କର {amount} ବାକି ଅଛି।', gave: '{shop} {day} ରେ ଆପଣଙ୍କ ଖାତାରେ {amount} ଉଧାର ଲେଖିଛି।', got: '{shop} କୁ {day} ରେ ଆପଣଙ୍କଠାରୁ {amount} ମିଳିଲା।',
    paid: '{shop} {day} ରେ ଆପଣଙ୍କୁ {amount} ଦେଲା।', took: '{shop} {day} ରେ ଆପଣଙ୍କ ଖାତାରେ {amount} ଜମା କଲା।', owe: 'ଏବେ ଆପଣଙ୍କୁ {amount} ଦେବାକୁ ଅଛି।', clear: 'ଏବେ କିଛି ବାକି ନାହିଁ।', back: '{shop} ଆପଣଙ୍କୁ {amount} ଦେବ।',
    see: 'ପୂରା ହିସାବ ଏଠାରେ ଦେଖନ୍ତୁ: {link}', pay: 'ପୂରା ହିସାବ ଦେଖନ୍ତୁ ଏବଂ UPI ରେ ଟଙ୍କା ଦିଅନ୍ତୁ: {link}', bill: '{shop} ର ବିଲ୍ {number}, {day}: {amount}।', billPaid: 'ପୂରା ଟଙ୍କା ମିଳିଗଲା। ଧନ୍ୟବାଦ।', billLeft: '{left} ବାକି ଅଛି।',
  },
};

const day = (d: string, lang: Lang) => new Date(`${d}T00:00:00Z`).toLocaleDateString(`${lang}-IN-u-nu-latn`, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '');
const words = (shop: Row) => WORDS[(shop.messageLang as Lang) ?? 'en'] ?? WORDS.en;

export interface Message { message: string; whatsapp: string; sms: string | null }
/** Links that open the shop's own WhatsApp or SMS with the message written. Nothing is sent until the shopkeeper sends it. */
function links(message: string, mobile?: string | null): Message {
  const to = mobile?.slice(1), text = encodeURIComponent(message);
  return { message, whatsapp: `https://wa.me/${to ?? ''}?text=${text}`, sms: to ? `sms:+${to}?body=${text}` : null };
}
const statement = (p: Row) => `${webUrl()}/s?t=${p.shareToken}`;

export function dueMessage(shop: Row, p: Row): Message {
  const w = words(shop);
  return links(fill([w.hello, w.due, shop.upiId ? w.pay : w.see].join(' '), { name: p.name, shop: shop.name, amount: rupees(p.balancePaise), link: statement(p) }), p.mobile);
}
/** What was just written, and where the account stands now. */
export function entryMessage(shop: Row, p: Row, e: Row): Message {
  const w = words(shop), owe: number = p.balancePaise;
  const what = p.type === 'SUPPLIER' ? (e.kind === 'GAVE' ? w.paid : w.took) : e.kind === 'GAVE' ? w.gave : w.got;
  const v = { name: p.name, shop: shop.name, day: day(e.entryDate, shop.messageLang), link: statement(p) };
  return links([fill(`${w.hello} ${what}`, { ...v, amount: rupees(e.amountPaise) }), fill(owe > 0 ? w.owe : owe < 0 ? w.back : w.clear, { ...v, amount: rupees(Math.abs(owe)) }), fill(owe > 0 && shop.upiId ? w.pay : w.see, v)].join(' '), p.mobile);
}
export function billMessage(shop: Row, b: Row, p?: Row): Message {
  const w = words(shop), left = b.totalPaise - b.paidPaise;
  const hello = b.partyId || b.partyName !== 'Cash sale' ? w.hello : w.hello.replace(' {name}', ''); // nobody was named on the bill
  const v = { name: b.partyName, shop: shop.name, day: day(b.billDate, shop.messageLang), number: b.number, amount: rupees(b.totalPaise), left: rupees(left), link: p ? statement(p) : '' };
  return links(fill([hello, w.bill, ...(b.type === 'ESTIMATE' ? [] : [left ? w.billLeft : w.billPaid]), ...(p && !p.archivedAt ? [left && shop.upiId ? w.pay : w.see] : [])].join(' '), v), p?.mobile);
}
