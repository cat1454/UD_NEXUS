/** Ghi log tối thiểu; mặc định là console, test truyền bản thu lại để kiểm tra. */
export interface Logger {
  info(message: string): void;
  error(message: string, error?: unknown): void;
}

export const consoleLogger: Logger = {
  info: (message) => console.info(message),
  error: (message, error) => console.error(message, error ?? ""),
};
