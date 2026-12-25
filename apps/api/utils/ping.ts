import { execFile } from "node:child_process";

// Whether this host lets us ping. Asked once at start and shown by /health:
// ping monitors are only worth offering where they can run.
let answer: boolean | null = null;
export const pings = () => answer;

export const tryPing = () => {
  execFile("ping", ["-c", "1", "1.1.1.1"], { timeout: 10_000 }, (error) => {
    answer = error === null;
  });
};
