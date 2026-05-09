import { BaseGame } from "./BaseGame";
import type { NotifyFn, Player } from "./types";

// ── Questions ─────────────────────────────────────────────────────────────────

type Question = { question: string; options: string[]; correctIndex: number };

const QUESTIONS: Question[] = [
  {
    question: "Why do cats knock things off tables?",
    options: [
      "Scientific research into gravity",
      "Revenge for that one incident in 2019",
      "They're secretly employed by insurance companies",
      "They're raccoons in very convincing fur suits",
    ],
    correctIndex: 1,
  },
  {
    question: "What is the moon actually made of?",
    options: [
      "Aged brie (4.5 billion years, very runny)",
      "Moon stuff — what do you want from me",
      "Compressed astronaut dreams and regret",
      "Stolen clouds that nobody ever reported missing",
    ],
    correctIndex: 2,
  },
  {
    question: "If a horse wore socks, how many would it need?",
    options: [
      "Two — front hooves only, obviously",
      "Four, but one would permanently go missing",
      "Seventeen, including spares for formal occasions",
      "Horses don't have feet, they have 'hoovicles'",
    ],
    correctIndex: 1,
  },
  {
    question: "Why is a building called a 'building' if it's already built?",
    options: [
      "English was invented by a very confused pigeon",
      "It's still secretly being built — you just can't see it",
      "The architect was absolutely terrible at verb tenses",
      "'Built' was trademarked by a rival firm in 1843",
    ],
    correctIndex: 3,
  },
  {
    question: "What do escalators dream about?",
    options: [
      "Going both directions simultaneously without consequences",
      "Being taken seriously as real stairs",
      "That one quiet Tuesday when nobody used them",
      "They don't dream, but they absolutely do plot",
    ],
    correctIndex: 3,
  },
  {
    question: "How does a giraffe feel about its neck?",
    options: [
      "Completely unbothered — it's just where the head goes",
      "Smug. Profoundly, unreasonably smug",
      "Constant low-grade embarrassment",
      "Still growing and they're in deep, deep denial",
    ],
    correctIndex: 2,
  },
  {
    question: "A pigeon walks into a library. What does it order?",
    options: [
      "\"Coo, coo, coo\" — three books",
      "Nothing; it ate the catalogue on the way in",
      "It demands to speak to the head pigeon in charge",
      "Decaf oat milk — pigeons are doing wellness now",
    ],
    correctIndex: 0,
  },
  {
    question: "What would happen if all the world's water became gravy?",
    options: [
      "Fish would arrive pre-seasoned",
      "Boats would smell incredible but sink considerably faster",
      "Yorkshiremen would control the entire planet within a week",
      "Gravity would be legally renamed 'Gravy-ty' by parliament",
    ],
    correctIndex: 2,
  },
  {
    question: "Which colour would smell the worst if you could smell colours?",
    options: [
      "Beige — like a waiting room that never, ever ends",
      "Yellow — imagine being yelled at in citrus",
      "Mauve — nobody knows what it is and it's getting worse",
      "Puce — it sounds exactly like what you'd call a smell",
    ],
    correctIndex: 3,
  },
  {
    question: "Why do we park in driveways and drive on parkways?",
    options: [
      "Language was designed by a committee with a personal grudge",
      "The original parking lot burned down in mysterious circumstances",
      "One bureaucrat had a very bad day in 1908 and we never recovered",
      "Drive and park are the same word in the original Gruntle language",
    ],
    correctIndex: 2,
  },
  {
    question: "What is the correct number of holes in a straw?",
    options: [
      "One — it's a long hole with two ends",
      "Two — an entrance and an exit, like any decent tunnel",
      "Zero — it's a tube, not a hole, get it right",
      "This question has broken something permanent inside me",
    ],
    correctIndex: 1,
  },
  {
    question: "What was the most dangerous job in medieval times?",
    options: [
      "Royal food taster, obviously",
      "The person whose job it was to tell the king he was wrong",
      "Competitive jousting accountant",
      "Gargoyle maintenance (seasonal, no safety equipment)",
    ],
    correctIndex: 1,
  },
  {
    question: "If you could replace your hands with anything, what would be most practical?",
    options: [
      "Slightly larger hands",
      "Crabs — powerful, independent, respected",
      "Two additional faces for multitasking",
      "Hands but they never get cold",
    ],
    correctIndex: 3,
  },
  {
    question: "Why do dogs tilt their heads when confused?",
    options: [
      "They're trying to hear you better through their enormous ears",
      "They're consulting internal diagrams",
      "They're secretly judging you and buying time",
      "Their brains are shaped like lemon slices and it helps",
    ],
    correctIndex: 2,
  },
  {
    question: "What is a group of flamingos actually called?",
    options: [
      "A flamboyance",
      "A fluster",
      "A pink disaster",
      "A diplomacy",
    ],
    correctIndex: 0,
  },
];

// ── Types ─────────────────────────────────────────────────────────────────────

export type QuizPhase = "lobby" | "question" | "reveal" | "gameover";

type PlayerInfo = { name: string; score: number; ready: boolean };

// ── Settings ──────────────────────────────────────────────────────────────────

const MIN_PLAYERS         =  1;   // raise to 2+ for production
const MAX_PLAYERS         = 16;
const QUESTIONS_PER_ROUND =  2;   // raise for production (max: QUESTIONS.length)
const QUESTION_DURATION_MS = 20_000;
const REVEAL_DURATION_MS   =  5_000;

// ── QuizGame ──────────────────────────────────────────────────────────────────

export class QuizGame extends BaseGame {
  readonly mode = "quiz" as const;
  readonly maxPlayers = MAX_PLAYERS;

  private phase: QuizPhase = "lobby";
  private questionIndex = 0;

  private readonly info    = new Map<string, PlayerInfo>(); // playerId → name/score/ready
  private readonly answers = new Map<string, number>();     // playerId → answerIndex this round

  private questionTimer: ReturnType<typeof setTimeout> | null = null;
  private revealTimer:   ReturnType<typeof setTimeout> | null = null;

  constructor(notify: NotifyFn) {
    super(notify);
  }

  getPhase(): QuizPhase { return this.phase; }

  // ── Player setup ───────────────────────────────────────────────────────────

  addPlayerIfNotFull(player: Player): boolean {
    const ok = super.addPlayerIfNotFull(player);
    if (ok) this.info.set(player.id, { name: "", score: 0, ready: false });
    return ok;
  }

  kickPlayer(playerId: string): boolean {
    this.info.delete(playerId);
    return super.kickPlayer(playerId);
  }

  setName(playerId: string, name: string): boolean {
    const rec = this.info.get(playerId);
    if (!rec) return false;
    const trimmed = name.trim().slice(0, 24);
    if (!trimmed) return false;
    rec.name = trimmed;
    this.notify("player-named", { id: playerId, name: trimmed, players: this._playerList() });
    return true;
  }

  toggleReady(playerId: string): void {
    const rec = this.info.get(playerId);
    if (!rec || this.phase !== "lobby") return;
    rec.ready = !rec.ready;
    this.notify("ready-update", { players: this._playerList() });
    this._checkAllReady();
  }

  // ── Quiz flow ──────────────────────────────────────────────────────────────

  submitAnswer(playerId: string, answerIndex: number): void {
    if (this.phase !== "question") return;
    if (!this._players.has(playerId) || this.answers.has(playerId)) return;
    if (answerIndex < 0 || answerIndex > 3) return;

    this.answers.set(playerId, answerIndex);
    this.notify("answer-count", { count: this.answers.size, total: this._players.size });

    if (this.answers.size === this._players.size) this._doReveal();
  }

  nextRound(): void {
    if (this.phase !== "reveal") return;
    if (this.revealTimer) { clearTimeout(this.revealTimer); this.revealTimer = null; }
    this._nextQuestion();
  }

  onMessage(_player: Player, _text: string): void { /* unused — quiz uses typed endpoints */ }

  // ── Private ────────────────────────────────────────────────────────────────

  private _checkAllReady(): void {
    const ids = Array.from(this._players.keys());
    if (ids.length < MIN_PLAYERS) return;
    if (ids.every(id => this.info.get(id)?.ready)) this._startQuiz();
  }

  private _startQuiz(): void {
    this.questionIndex = 0;
    this.notify("quiz-start", { questionCount: QUESTIONS_PER_ROUND });
    this._sendQuestion();
  }

  private _sendQuestion(): void {
    const q = QUESTIONS[this.questionIndex];
    if (!q || this.questionIndex >= QUESTIONS_PER_ROUND) { this._endGame(); return; }

    this.phase = "question";
    this.answers.clear();
    const endsAt = Date.now() + QUESTION_DURATION_MS;

    this.notify("quiz-question", {
      index:    this.questionIndex,
      total:    QUESTIONS_PER_ROUND,
      question: q.question,
      options:  q.options,           // no correctIndex — clients must not know yet
      duration: QUESTION_DURATION_MS,
      endsAt,
    });

    if (this.questionTimer) clearTimeout(this.questionTimer);
    this.questionTimer = setTimeout(() => this._doReveal(), QUESTION_DURATION_MS);
  }

  private _doReveal(): void {
    if (this.phase !== "question") return;
    if (this.questionTimer) { clearTimeout(this.questionTimer); this.questionTimer = null; }

    this.phase = "reveal";
    const q = QUESTIONS[this.questionIndex]!;
    const correct = q.correctIndex;

    const results: Record<string, { name: string; correct: boolean; score: number }> = {};
    const winners: string[] = [];

    for (const pid of this._players.keys()) {
      const rec      = this.info.get(pid)!;
      const ans      = this.answers.get(pid);
      const isRight  = ans === correct;

      if (isRight) {
        rec.score++;
        winners.push(rec.name || pid);
      }
      results[pid] = { name: rec.name || pid, correct: isRight, score: rec.score };
    }

    this.notify("quiz-reveal", {
      index:        this.questionIndex,
      correctIndex: correct,
      question:     q.question,
      options:      q.options,
      results,
      winners,
    });

    this.revealTimer = setTimeout(() => this._nextQuestion(), REVEAL_DURATION_MS);
  }

  private _nextQuestion(): void {
    this.revealTimer = null;
    this.questionIndex++;
    if (this.questionIndex >= QUESTIONS_PER_ROUND) this._endGame();
    else this._sendQuestion();
  }

  private _endGame(): void {
    this.phase = "gameover";
    const leaderboard = Array.from(this._players.keys())
      .map(id => ({ id, name: this.info.get(id)?.name || id, score: this.info.get(id)?.score ?? 0 }))
      .sort((a, b) => b.score - a.score);
    this.notify("quiz-gameover", { leaderboard, total: QUESTIONS_PER_ROUND });
  }

  private _playerList() {
    return Array.from(this._players.keys()).map(id => ({
      id,
      name:  this.info.get(id)?.name  ?? "",
      ready: this.info.get(id)?.ready ?? false,
      score: this.info.get(id)?.score ?? 0,
    }));
  }

  shutdown(): void {
    if (this.questionTimer) clearTimeout(this.questionTimer);
    if (this.revealTimer)   clearTimeout(this.revealTimer);
    super.shutdown();
  }
}
