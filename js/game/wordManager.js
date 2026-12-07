/**
 * WordGameManager — Styrer ordjagten:
 * 1) Starter altid med FAR -> MOR -> CARL -> THEO
 * 2) Fortsætter med tilfældigt blandede danske børneord fra spil til spil
 * 3) Præsenterer hvert nyt ord mundtligt i en dansk intro-sætning
 * 4) Kræver at bogstaverne rammes i rigtig stave-rækkefølge (og afviser forkerte med brummen)
 */

import {
  LETTER_DATA,
  RANDOM_CHILD_WORDS,
  buildIntroSentence,
  createGameWordQueue,
  getSpokenWord,
  shuffleWords
} from '../data/danishContent.js';

export class WordGameManager {
  constructor({ audio, skyWord, letterStations, callbacks = {} }) {
    this.audio = audio;
    this.skyWord = skyWord;
    this.letterStations = letterStations;
    this.callbacks = callbacks;

    this.wordQueue = createGameWordQueue();
    this.wordIndex = -1;
    this.currentWord = '';
    this.currentIntroSentence = '';
    this.lastIntroTemplate = '';
    this.nextLetterIndex = 0;
    this.completedWordsCount = 0;
    this.transitioning = false;
  }

  startFirstWord() {
    this.wordIndex = 0;
    this._activateWord(this.wordQueue[0], true);
  }

  nextWord() {
    this.wordIndex++;
    if (this.wordIndex >= this.wordQueue.length) {
      // Bland en ny runde børneord hvis man har spillet alle 50+ ord igennem
      this.wordQueue.push(...shuffleWords(RANDOM_CHILD_WORDS));
    }
    this._activateWord(this.wordQueue[this.wordIndex], true);
  }

  _activateWord(word, speakIntro = true) {
    this.currentWord = word.toUpperCase();
    this.nextLetterIndex = 0;
    this.transitioning = false;

    const intro = buildIntroSentence(this.currentWord, this.lastIntroTemplate);
    this.currentIntroSentence = intro.sentence;
    this.lastIntroTemplate = intro.template;

    if (this.skyWord) {
      this.skyWord.setWord(this.currentWord);
    }
    if (this.callbacks.onNewWord) {
      this.callbacks.onNewWord(this.currentWord, this.currentIntroSentence);
    }
    if (speakIntro && this.audio) {
      this.audio.speak(this.currentIntroSentence, { rate: 0.94, pitch: 1.05 });
    }
  }

  repeatCurrentWordIntro() {
    if (!this.currentWord || !this.audio) return;
    this.audio.speak(this.currentIntroSentence, { rate: 0.92, pitch: 1.05 });
  }

  getNextNeededLetter() {
    if (!this.currentWord || this.transitioning) return '';
    return this.currentWord[this.nextLetterIndex] || '';
  }

  /**
   * Kaldes når kuglen lander i en bogstav-lavning på spillepladen.
   * Returnerer 'correct' | 'word_completed' | 'wrong' | 'ignored'.
   */
  handleStationHit(hitLetter) {
    if (this.transitioning || !this.currentWord) {
      return 'ignored';
    }

    const expected = this.currentWord[this.nextLetterIndex];
    if (hitLetter === expected) {
      const hitIndex = this.nextLetterIndex;
      this.nextLetterIndex++;

      const letterInfo = LETTER_DATA[hitLetter];
      if (this.skyWord) {
        this.skyWord.highlightLetterAt(hitIndex);
      }
      if (this.letterStations) {
        this.letterStations.triggerCorrect(hitLetter);
      }
      if (this.audio) {
        this.audio.playCorrectChime(hitIndex);
      }
      if (this.callbacks.onCorrectLetter) {
        this.callbacks.onCorrectLetter(letterInfo, hitIndex, this.currentWord);
      }

      const isWordDone = this.nextLetterIndex >= this.currentWord.length;
      if (!isWordDone) {
        if (this.audio && letterInfo) {
          this.audio.speak(letterInfo.spokenPhrase, { rate: 0.93, pitch: 1.05 });
        }
        return 'correct';
      }

      // Hele ordet på himlen er nu stavet i rigtig rækkefølge!
      this.transitioning = true;
      this.completedWordsCount++;
      const finishedWord = this.currentWord;

      if (this.callbacks.onWordCompleted) {
        this.callbacks.onWordCompleted(finishedWord, this.completedWordsCount);
      }

      this._runWordCompletionSequence(letterInfo, finishedWord);
      return 'word_completed';
    }

    // Forkert bogstav i rækkefølgen -> afvisende brummen!
    if (this.letterStations) {
      this.letterStations.triggerWrong(hitLetter);
    }
    if (this.audio) {
      this.audio.playWrongBuzz();
    }
    if (this.callbacks.onWrongLetter) {
      this.callbacks.onWrongLetter(hitLetter, expected);
    }
    return 'wrong';
  }

  async _runWordCompletionSequence(lastLetterInfo, finishedWord) {
    // 1) Læs først sidste bogstav + dets værktøj/dyr/frugt højt
    if (this.audio && lastLetterInfo) {
      await this.audio.speak(lastLetterInfo.spokenPhrase, { rate: 0.94, pitch: 1.05 });
    }

    // 2) Fejr hele ordet med fanfare, konfetti på himlen og stolt dansk oplæsning
    if (this.skyWord) {
      this.skyWord.celebrateFullWord();
    }
    if (this.audio) {
      this.audio.playWordFanfare();
      const spoken = getSpokenWord(finishedWord);
      await this.audio.speak(`Flot klaret! Du stavede til ${spoken}!`, {
        rate: 0.95,
        pitch: 1.08
      });
    }

    // 3) Kort pusterum og skift til næste ord på himlen
    setTimeout(() => {
      this.nextWord();
    }, 650);
  }
}
