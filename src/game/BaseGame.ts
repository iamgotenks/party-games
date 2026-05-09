import type { IGameMode } from "./IGameMode";
import type { GameModeId, NotifyFn, Player } from "./types";

export abstract class BaseGame implements IGameMode {
  protected readonly _players = new Map<string, Player>();
  protected _round = 1;
  protected readonly notify: NotifyFn;

  constructor(notify: NotifyFn) {
    this.notify = notify;
  }

  abstract readonly mode: GameModeId;
  abstract readonly maxPlayers: number;
  abstract onMessage(player: Player, text: string): void;
  abstract nextRound(): void;

  addPlayerIfNotFull(player: Player): boolean {
    if (this._players.has(player.id)) return false;
    if (this._players.size >= this.maxPlayers) return false;
    this._players.set(player.id, player);
    this.notify("player-joined", { id: player.id, round: this._round });
    return true;
  }

  kickPlayer(playerId: string): boolean {
    const removed = this._players.delete(playerId);
    if (removed) this.notify("player-kicked", { id: playerId });
    return removed;
  }

  shutdown(): void {
    this._players.clear();
    this.notify("game-shutdown", { mode: this.mode });
  }

  get round(): number {
    return this._round;
  }

  getPlayers(): ReadonlyMap<string, Player> {
    return this._players;
  }
}
