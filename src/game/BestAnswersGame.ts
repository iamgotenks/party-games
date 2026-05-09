import { BaseGame } from "./BaseGame";
import type { NotifyFn, Player } from "./types";

export type BestPhase = "lobby" | "answering" | "voting" | "vote-result" | "gameover";

type PlayerInfo = { name: string; score: number; ready: boolean };
type Question   = { question: string; fillers: string[] };

const QUESTIONS: Question[] = [
  {
    question: "What's the real reason dinosaurs went extinct?",
    fillers: [
      "They simply got bored and moved on",
      "Lost a bet with a suspiciously confident meteorite",
      "Scheduling conflict — they had a thing that day",
      "The consultant said extinction was 'a good strategic pivot'",
    ],
  },
  {
    question: "How would you explain the internet to someone from the 1800s?",
    fillers: [
      "A magic painting full of strangers who are angry for free",
      "The world's largest and most unreliable library",
      "Electricity that learned to shout",
      "All the newspapers, but faster and considerably worse",
    ],
  },
  {
    question: "What would be the worst superpower to have every single day?",
    fillers: [
      "Knowing exactly how many calories are in everything you see",
      "Hearing every thought — mostly complaints",
      "Flight, but only horizontally and very slowly",
      "Always knowing what time it is, to the exact millisecond",
    ],
  },
  {
    question: "What would a cat write in its memoirs?",
    fillers: [
      "An exposé on the can opener incident of 2019",
      "Observations on the humans who believe they are in charge",
      "Fourteen years of grievances, mostly about mornings",
      "A detailed timeline of every meal that arrived late",
    ],
  },
  {
    question: "If Earth had a Yelp review, what would the top complaint be?",
    fillers: [
      "Loved the concept, but too many wasps",
      "Great atmosphere but the customer service response time is 65 million years",
      "No refund policy on bad weather",
      "Pigeons are everywhere and no one seems to be managing them",
    ],
  },
  {
    question: "What is the most suspicious thing you could find in a wizard's fridge?",
    fillers: [
      "Three unlabelled jars of 'definitely not eyeballs'",
      "A to-do list that predates written language",
      "The neighbour's cat, somehow completely unharmed",
      "A receipt for something called 'essence of regret'",
    ],
  },
  {
    question: "What would you write on a warning label for yourself?",
    fillers: [
      "Prone to long silences that mean absolutely nothing",
      "May contain strong opinions about cheese",
      "Do not expose to Mondays before 10am",
      "Side effects include unsolicited recommendations and extended eye contact",
    ],
  },
  {
    question: "What is the most polite way to cancel plans you never wanted to make?",
    fillers: [
      "'Something came up' (it did: my sofa)",
      "A formal letter of regret, handwritten, sent six days after the event",
      "Simply not going and hoping nobody notices for a while",
      "'I have a prior commitment' — to lying face down in the dark",
    ],
  },
  {
    question: "What excuse would aliens give for not visiting us?",
    fillers: [
      "They watched our reality TV and made a unanimous group decision",
      "The commute didn't pencil out",
      "They filed the paperwork but bureaucracy is apparently universal",
      "The reviews were mixed and honestly they trust the reviews",
    ],
  },
  {
    question: "What is the worst thing you could accidentally say at a job interview?",
    fillers: [
      "'I don't really need this job — do you?'",
      "'Your logo reminds me of my ex'",
      "'I perform best unsupervised, at home, in complete silence'",
      "'How soon can I start taking medical leave?'",
    ],
  },
];

// ── Settings ──────────────────────────────────────────────────────────────────

const MIN_PLAYERS         =  2;    // raise to 3 for production
const MAX_PLAYERS         = 16;
const QUESTIONS_PER_ROUND =  2;    // raise for production (max: QUESTIONS.length)
const ANSWER_DURATION_MS  = 45_000;
const VOTE_DURATION_MS    = 20_000;
const RESULT_DURATION_MS  = 10_000;

// ── Internal ───────────────────────────────────────────────────────────────────

const FILLER_ID = "__filler__";

export class BestAnswersGame extends BaseGame {
  readonly mode = "best" as const;
  readonly maxPlayers = MAX_PLAYERS;

  private phase: BestPhase = "lobby";
  private questionIndex    = 0;

  private readonly info       = new Map<string, PlayerInfo>();
  private readonly allAnswers = new Map<number, Map<string, string>>();
  private currentAnswers      = new Map<string, string>();

  private votingOptions: string[] = [];
  private votingOwners:  string[] = [];
  private currentVotes   = new Map<string, number>();

  private answerTimer: ReturnType<typeof setTimeout> | null = null;
  private voteTimer:   ReturnType<typeof setTimeout> | null = null;
  private resultTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(notify: NotifyFn) { super(notify); }

  getPhase(): BestPhase { return this.phase; }

  // ── Lobby ──────────────────────────────────────────────────────────────────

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

  // ── Phase 1: Answering ─────────────────────────────────────────────────────

  submitTextAnswer(playerId: string, answer: string): void {
    if (this.phase !== "answering") return;
    if (!this._players.has(playerId) || this.currentAnswers.has(playerId)) return;
    const trimmed = answer.trim().slice(0, 200);
    if (!trimmed) return;
    this.currentAnswers.set(playerId, trimmed);
    this.notify("best-answer-count", { count: this.currentAnswers.size, total: this._players.size });
    if (this.currentAnswers.size === this._players.size) this._finishAnswering();
  }

  // ── Phase 2: Voting ────────────────────────────────────────────────────────

  submitVote(playerId: string, optionIndex: number): void {
    if (this.phase !== "voting") return;
    if (!this._players.has(playerId) || this.currentVotes.has(playerId)) return;
    if (optionIndex < 0 || optionIndex >= this.votingOptions.length) return;
    if (this.votingOwners[optionIndex] === playerId) return;
    this.currentVotes.set(playerId, optionIndex);
    this.notify("best-vote-count", { count: this.currentVotes.size, total: this._players.size });
    if (this.currentVotes.size === this._players.size) this._finishVoting();
  }

  nextRound(): void { /* auto-driven by timers */ }
  onMessage(_player: Player, _text: string): void {}

  // ── Private ────────────────────────────────────────────────────────────────

  private _checkAllReady(): void {
    const ids = Array.from(this._players.keys());
    if (ids.length < MIN_PLAYERS) return;
    if (ids.every(id => this.info.get(id)?.ready)) this._startGame();
  }

  private _startGame(): void {
    this.questionIndex = 0;
    this.notify("best-start", { questionCount: QUESTIONS_PER_ROUND });
    this._sendAnswerQuestion();
  }

  private _sendAnswerQuestion(): void {
    const q = QUESTIONS[this.questionIndex];
    if (!q || this.questionIndex >= QUESTIONS_PER_ROUND) { this._startVotingPhase(); return; }
    this.phase = "answering";
    this.currentAnswers = new Map();
    const endsAt = Date.now() + ANSWER_DURATION_MS;
    this.notify("best-question", {
      index:    this.questionIndex,
      total:    QUESTIONS_PER_ROUND,
      question: q.question,
      duration: ANSWER_DURATION_MS,
      endsAt,
    });
    if (this.answerTimer) clearTimeout(this.answerTimer);
    this.answerTimer = setTimeout(() => this._finishAnswering(), ANSWER_DURATION_MS);
  }

  private _finishAnswering(): void {
    if (this.phase !== "answering") return;
    if (this.answerTimer) { clearTimeout(this.answerTimer); this.answerTimer = null; }
    this.allAnswers.set(this.questionIndex, new Map(this.currentAnswers));
    this.questionIndex++;
    this._sendAnswerQuestion();
  }

  private _startVotingPhase(): void {
    this.questionIndex = 0;
    this._sendVotingQuestion();
  }

  private _sendVotingQuestion(): void {
    const q = QUESTIONS[this.questionIndex];
    if (!q || this.questionIndex >= QUESTIONS_PER_ROUND) { this._endGame(); return; }

    this.phase = "voting";
    this.currentVotes = new Map();

    const playerAnswers = this.allAnswers.get(this.questionIndex) ?? new Map<string, string>();
    const options: string[] = [];
    const owners:  string[] = [];
    for (const [pid, text] of playerAnswers) { options.push(text); owners.push(pid); }

    const fillers = [...q.fillers];
    shuffle(fillers);
    while (options.length < 4 && fillers.length > 0) {
      options.push(fillers.pop()!);
      owners.push(FILLER_ID);
    }

    const idxs = Array.from({ length: options.length }, (_, i) => i);
    shuffle(idxs);
    this.votingOptions = idxs.map(i => options[i]);
    this.votingOwners  = idxs.map(i => owners[i]);

    const endsAt = Date.now() + VOTE_DURATION_MS;
    this.notify("best-voting", {
      index:        this.questionIndex,
      total:        QUESTIONS_PER_ROUND,
      question:     q.question,
      options:      this.votingOptions,
      optionOwners: this.votingOwners,
      duration:     VOTE_DURATION_MS,
      endsAt,
    });
    if (this.voteTimer) clearTimeout(this.voteTimer);
    this.voteTimer = setTimeout(() => this._finishVoting(), VOTE_DURATION_MS);
  }

  private _finishVoting(): void {
    if (this.phase !== "voting") return;
    if (this.voteTimer) { clearTimeout(this.voteTimer); this.voteTimer = null; }
    this.phase = "vote-result";

    const voteCounts = new Array<number>(this.votingOptions.length).fill(0);
    for (const idx of this.currentVotes.values()) voteCounts[idx]++;

    for (let i = 0; i < this.votingOwners.length; i++) {
      const owner = this.votingOwners[i];
      if (owner !== FILLER_ID) {
        const rec = this.info.get(owner);
        if (rec) rec.score += voteCounts[i];
      }
    }

    const ownerNames = this.votingOwners.map(o =>
      o === FILLER_ID ? null : (this.info.get(o)?.name ?? o)
    );

    const voters = this.votingOptions.map((_, i) => {
      const names: string[] = [];
      for (const [vid, optIdx] of this.currentVotes) {
        if (optIdx === i) names.push(this.info.get(vid)?.name ?? vid);
      }
      return names;
    });

    this.notify("best-vote-result", {
      index:        this.questionIndex,
      total:        QUESTIONS_PER_ROUND,
      question:     QUESTIONS[this.questionIndex]!.question,
      options:      this.votingOptions,
      optionOwners: this.votingOwners,
      ownerNames,
      votes:        voteCounts,
      voters,
    });

    this.resultTimer = setTimeout(() => {
      this.resultTimer = null;
      this.questionIndex++;
      this._sendVotingQuestion();
    }, RESULT_DURATION_MS);
  }

  private _endGame(): void {
    this.phase = "gameover";
    const leaderboard = Array.from(this._players.keys())
      .map(id => ({ name: this.info.get(id)?.name ?? id, score: this.info.get(id)?.score ?? 0 }))
      .sort((a, b) => b.score - a.score);
    this.notify("best-gameover", { leaderboard, total: QUESTIONS_PER_ROUND });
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
    if (this.answerTimer)  clearTimeout(this.answerTimer);
    if (this.voteTimer)    clearTimeout(this.voteTimer);
    if (this.resultTimer)  clearTimeout(this.resultTimer);
    super.shutdown();
  }
}

function shuffle<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}
