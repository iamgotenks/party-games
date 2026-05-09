import type { GameModeId, Player } from "./types";

export interface IGameMode {
  readonly mode: GameModeId;
  readonly round: number;
  readonly maxPlayers: number;

  /** Returns true if the player was added, false if the game is full or player already joined. */
  addPlayerIfNotFull(player: Player): boolean;

  /** Returns true if the player existed and was removed. */
  kickPlayer(playerId: string): boolean;

  /** Tally current round and advance to the next one. */
  nextRound(): void;

  /** End the game and clear all state. */
  shutdown(): void;

  /** Called for every incoming UDP message from a player already in the game. */
  onMessage(player: Player, text: string): void;

  getPlayers(): ReadonlyMap<string, Player>;
}
