export type GameModeId = "best" | "correct" | "quiz";

export type Player = {
  readonly id: string;       // "ip:port"
  readonly address: string;
  readonly port: number;
  readonly joinedAt: number;
};

export type NotifyFn = (event: string, data: unknown) => void;
