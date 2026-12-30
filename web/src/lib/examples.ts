/** Examples for the new task line: a random task with a random time, every one understood by the smart entry. */
const EXAMPLES = {
  cs: {
    tasks: [
      ["Zavolat zubaři", "#zdraví"],
      ["Koupit dárek mámě", "#rodina"],
      ["Zaplatit nájem", "každý měsíc #domácnost"],
      ["Zalít kytky", "každé 3 dny"],
      ["Objednat auto do servisu", "!!"],
      ["Vrátit knihy do knihovny", ""],
      ["Vyzvednout balík", "!"],
      ["Poslat fakturu", "každý měsíc #práce"],
      ["Umýt okna", "#domácnost"],
      ["Zarezervovat stůl na večeři", ""],
      ["Prodloužit pojištění", "každý rok !!"],
      ["Připravit prezentaci", "#práce !!!"],
      ["Vyměnit filtr na vodu", "každé 2 měsíce"],
      ["Zabalit na dovolenou", "#cesty"],
      ["Naplánovat výlet", "#rodina"],
      ["Zálohovat fotky", "každý týden"],
    ],
    when: ["zítra v 9", "zítra v 17:30", "pozítří v 10", "v pondělí v 8:30", "v úterý", "ve čtvrtek v 14", "v pátek v 16", "za 3 dny", "za 2 týdny"],
  },
  en: {
    tasks: [
      ["Call the dentist", "#health"],
      ["Buy a present for mum", "#family"],
      ["Pay the rent", "every month #home"],
      ["Water the plants", "every 3 days"],
      ["Book a car service", "!!"],
      ["Return the library books", ""],
      ["Pick up the parcel", "!"],
      ["Send the invoice", "every month #work"],
      ["Clean the windows", "#home"],
      ["Reserve a table for dinner", ""],
      ["Renew the insurance", "every year !!"],
      ["Prepare the presentation", "#work !!!"],
      ["Change the water filter", "every 2 months"],
      ["Pack for the holiday", "#travel"],
      ["Plan a trip", "#family"],
      ["Back up photos", "every week"],
    ],
    when: ["tomorrow at 9am", "tomorrow at 5:30pm", "on Monday at 8:30am", "on Tuesday", "on Thursday at 2pm", "on Friday at 4pm", "in 3 days", "in 2 weeks"],
  },
} as const;

let last = -1;

/** A new example each time; never the same task twice in a row. */
export function taskExample(lang: keyof typeof EXAMPLES, random: () => number = Math.random): string {
  const { tasks, when } = EXAMPLES[lang];
  let i = Math.floor(random() * tasks.length);
  if (i === last) i = (i + 1) % tasks.length;
  last = i;
  const [title, rest] = tasks[i]!;
  return [title, when[Math.floor(random() * when.length)]!, rest].filter(Boolean).join(" ");
}

/** Every possible example with its bare title, for the tests. */
export const allTaskExamples = (lang: keyof typeof EXAMPLES) =>
  EXAMPLES[lang].tasks.flatMap(([title, rest]) => EXAMPLES[lang].when.map((w) => ({ title, rest, line: [title, w, rest].filter(Boolean).join(" ") })));
