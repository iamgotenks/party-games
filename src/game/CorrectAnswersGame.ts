import { BaseGame } from "./BaseGame";
import type { NotifyFn, Player } from "./types";

// ── Settings ──────────────────────────────────────────────────────────────────

const MIN_PLAYERS = 1;   // raise for production
const MAX_PLAYERS = 16;

export class CorrectAnswersGame extends BaseGame {
  readonly mode = "correct" as const;
  readonly maxPlayers = MAX_PLAYERS;

  private correctAnswer: string | null = null;
  private roundWinner: string | null = null;
  private readonly scores = new Map<string, number>(); // playerId → cumulative score

  constructor(notify: NotifyFn) {
    super(notify);
  }

  /** Host sets the correct answer for the current round via server API. */
  setAnswer(answer: string): void {
    this.correctAnswer = answer.trim().toLowerCase();
    this.roundWinner = null;
    this.notify("round-started", { round: this._round });
  }

  onMessage(player: Player, text: string): void {
    if (this.correctAnswer === null || this.roundWinner !== null) return;

    if (text.trim().toLowerCase() === this.correctAnswer) {
      this.roundWinner = player.id;
      const score = (this.scores.get(player.id) ?? 0) + 1;
      this.scores.set(player.id, score);
      this.notify("correct-answer", { winner: player.id, score, round: this._round });
    } else {
      this.notify("wrong-answer", { id: player.id, round: this._round });
    }
  }

  nextRound(): void {
    this.notify("round-results", {
      round: this._round,
      winner: this.roundWinner,
      scores: Object.fromEntries(this.scores),
    });
    this._round++;
    this.correctAnswer = null;
    this.roundWinner = null;
  }

  getScores(): ReadonlyMap<string, number> {
    return this.scores;
  }
}
