/**
 * Dansk indhold til 3D Bogstav-Landskab (4–6 år).
 * Indeholder de 12 aktive bogstaver (FAR, MOR, CARL, THEO + S og K),
 * deres tilknyttede værktøj/dyr/frugt, startordene, børneordlisten
 * samt varierede danske intro-sætninger.
 */

export const LETTER_DATA = {
  A: {
    letter: 'A',
    category: 'Frugt',
    word: 'Appelsin',
    icon: '🍊',
    color: 0xff8f00,
    spokenPhrase: 'A, som i appelsin'
  },
  C: {
    letter: 'C',
    category: 'Frugt',
    word: 'Citron',
    icon: '🍋',
    color: 0xfdd835,
    spokenPhrase: 'C, som i citron'
  },
  E: {
    letter: 'E',
    category: 'Dyr',
    word: 'Elefant',
    icon: '🐘',
    color: 0x4fc3f7,
    spokenPhrase: 'E, som i elefant'
  },
  F: {
    letter: 'F',
    category: 'Dyr',
    word: 'Får',
    icon: '🐑',
    color: 0xff5722,
    spokenPhrase: 'F, som i får'
  },
  H: {
    letter: 'H',
    category: 'Værktøj',
    word: 'Hammer',
    icon: '🔨',
    color: 0xef5350,
    spokenPhrase: 'H, som i hammer'
  },
  K: {
    letter: 'K',
    category: 'Frugt',
    word: 'Kirsebær',
    icon: '🍒',
    color: 0xd81b60,
    spokenPhrase: 'K, som i kirsebær'
  },
  L: {
    letter: 'L',
    category: 'Dyr',
    word: 'Løve',
    icon: '🦁',
    color: 0xffa726,
    spokenPhrase: 'L, som i løve'
  },
  M: {
    letter: 'M',
    category: 'Frugt',
    word: 'Melon',
    icon: '🍉',
    color: 0x3949ab,
    spokenPhrase: 'M, som i melon'
  },
  O: {
    letter: 'O',
    category: 'Dyr',
    word: 'Orm',
    icon: '🐛',
    color: 0xab47bc,
    spokenPhrase: 'O, som i orm'
  },
  R: {
    letter: 'R',
    category: 'Værktøj',
    word: 'Rive',
    icon: '🧹',
    color: 0x26a69a,
    spokenPhrase: 'R, som i rive'
  },
  S: {
    letter: 'S',
    category: 'Værktøj',
    word: 'Sav',
    icon: '🪚',
    color: 0x29b6f6,
    spokenPhrase: 'S, som i sav'
  },
  T: {
    letter: 'T',
    category: 'Værktøj',
    word: 'Tang',
    icon: '🔧',
    color: 0x7e57c2,
    spokenPhrase: 'T, som i tang'
  }
};

export const ACTIVE_LETTERS = Object.keys(LETTER_DATA);

// Altid de første 4 ord i hvert spil
export const STARTER_WORDS = ['FAR', 'MOR', 'CARL', 'THEO'];

// Efterfølgende børnevenlige danske ord (blandes tilfældigt fra spil til spil)
export const RANDOM_CHILD_WORDS = [
  // Dyr
  'KAT', 'KO', 'HEST', 'ORM', 'LAM', 'HARE', 'LAKS', 'LOS', 'KAMEL', 'STORK',
  // Korte og mellem-lange hverdagsord
  'SOL', 'OST', 'SKO', 'HAT', 'TAK', 'KAM', 'RAT', 'ARM', 'MEL', 'TAL',
  'TRE', 'TO', 'TE', 'MOS', 'KLO', 'SOK', 'KOK',
  'STOL', 'SLOT', 'SALT', 'SKAT', 'ROSE', 'HALE', 'KRAM', 'KOST', 'STOK',
  'KORT', 'LOFT', 'HELT', 'FEST', 'FART', 'FLOT', 'KLAR', 'TELT', 'FOTO',
  // Længere / lidt sværere udfordringer til 5-6 årige
  'SKOLE', 'TASKE', 'MASKE', 'HOTEL', 'STORM', 'TOMAT', 'KAKAO',
  'FLASKE', 'FASTER', 'MOSTER', 'TRAKTOR'
];

// Udtale-form så dansk TTS udtaler ord naturligt og ikke som forkortelser
const SPOKEN_OVERRIDES = {
  FAR: 'far',
  MOR: 'mor',
  CARL: 'Carl',
  THEO: 'Theo'
};

export function getSpokenWord(word) {
  const upper = word.toUpperCase();
  if (SPOKEN_OVERRIDES[upper]) {
    return SPOKEN_OVERRIDES[upper];
  }
  return upper.toLowerCase();
}

export const INTRO_TEMPLATES_NORMAL = [
  'Kan du stave til {word}?',
  'Nu kommer ordet {word}!',
  'Prøv om du kan finde bogstaverne til {word}!',
  'Næste ord på himlen er {word}!',
  'Kan du rulle kuglen hen og stave til {word}?'
];

export const INTRO_TEMPLATES_CHALLENGING = [
  'Her er en svær en: kan du stave til {word}?',
  'Nu kommer en svær en: {word}!',
  'Her er et langt ord — kan du stave til {word}?',
  'Nu bliver det spændende! Ordet er {word}!'
];

export function isChallengingWord(word) {
  const upper = word.toUpperCase();
  if (upper.length >= 5) return true;
  const uniqueCount = new Set(upper.split('')).size;
  return uniqueCount < upper.length;
}

export function buildIntroSentence(word, previousTemplate = '') {
  const spoken = getSpokenWord(word);
  const pool = isChallengingWord(word)
    ? INTRO_TEMPLATES_CHALLENGING
    : INTRO_TEMPLATES_NORMAL;

  const candidates = pool.filter((t) => t !== previousTemplate);
  const chosen = candidates[Math.floor(Math.random() * candidates.length)] || pool[0];
  return {
    sentence: chosen.replace('{word}', spoken),
    template: chosen
  };
}

export function shuffleWords(words, rng = Math.random) {
  const copy = [...words];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function createGameWordQueue(rng = Math.random) {
  return [...STARTER_WORDS, ...shuffleWords(RANDOM_CHILD_WORDS, rng)];
}
