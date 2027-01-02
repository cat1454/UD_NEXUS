/** Bề rộng cần chừa bên phải vùng nội dung chính để khung chat nổi không che chữ. */
export function dockInset(mainRight: number, dockLeft: number, mainWidth: number): number {
  const inset = Math.max(0, mainRight - dockLeft + 16);
  // Không bóp nội dung chính quá hẹp (dưới 480px).
  return mainWidth - inset < 480 ? 0 : inset;
}
