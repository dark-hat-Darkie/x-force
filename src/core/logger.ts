import pino from "pino";

const isCI = !!(process.env.CI || process.env.GITHUB_ACTIONS);

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (isCI ? "info" : "debug"),
  ...(isCI
    ? {}
    : {
        transport: {
          target: "pino-pretty",
          options: {
            colorize: true,
            translateTime: "HH:MM:ss",
            ignore: "pid,hostname",
          },
        },
      }),
});

export function createChildLogger(name: string) {
  return logger.child({ component: name });
}
