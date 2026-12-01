import type { Container } from "@open-apiary/container";
import type { Context, Log, LogData, LogLevel } from "@open-apiary/schema";

import { LogContract } from "@open-apiary/schema";

/** The levels of the log, from the least to the most severe. */
const LEVELS: readonly LogLevel[] = ["debug", "info", "warn", "error"];

/**
 * Makes a value of the data fit for JSON: an error becomes its name, its
 * message, its stack, and its cause, and a bigint becomes its digits.
 */
const plain = (_key: string, value: unknown): unknown => {
  if (value instanceof Error) {
    return {
      ...value,
      name: value.name,
      message: value.message,
      stack: value.stack,
      ...(value.cause !== undefined && { cause: value.cause }),
    };
  }
  return typeof value === "bigint" ? value.toString() : value;
};

/**
 * The log that `makeApiary` provides: each entry is one line of JSON on
 * the standard output, with its `level`, its `time`, its `message`, and
 * the members of its data. It writes no entry under its `level`, which is
 * `info`. A subclass sets another:
 *
 * ```ts
 * export default class VerboseLog extends StdoutLog {
 *   protected override readonly level = "debug";
 * }
 * ```
 */
export class StdoutLog implements Log {
  static readonly contract = LogContract;

  /** The least severe level that the log writes. */
  protected readonly level: LogLevel = "info";

  debug(message: string, data?: LogData): void {
    this.write("debug", message, data);
  }

  info(message: string, data?: LogData): void {
    this.write("info", message, data);
  }

  warn(message: string, data?: LogData): void {
    this.write("warn", message, data);
  }

  error(message: string, data?: LogData): void {
    this.write("error", message, data);
  }

  private write(level: LogLevel, message: string, data?: LogData): void {
    if (LEVELS.indexOf(level) < LEVELS.indexOf(this.level)) {
      return;
    }
    const head = { level, time: new Date().toISOString(), message };
    let line: string;
    try {
      line = JSON.stringify({ ...data, ...head }, plain);
    } catch {
      // The data has a cycle, or a value that refuses JSON. The entry
      // stays, without it.
      line = JSON.stringify(head);
    }
    console.log(line);
  }
}

/**
 * Provides the log to a container that has no class under its contract,
 * so every call has one. A class that the container has stays. Returns
 * the container.
 */
export const withBase = (container: Container<Context>): Container<Context> => {
  if (!container.has(LogContract)) {
    container.provide(LogContract, StdoutLog);
  }
  return container;
};
