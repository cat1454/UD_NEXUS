// Component nền và trạng thái dùng chung của design system (T-037, T-038).
// Màn hình chỉ dùng các component và token này, không tự đặt màu.
export { Button, type ButtonProps, type ButtonSize, type ButtonVariant } from "./button";
export { Card, type CardProps } from "./card";
export {
  DEADLINE_WARNING_SECONDS,
  SESSION_WARNING_SECONDS,
  computeRemainingPercent,
  computeRemainingSeconds,
  computeServerOffsetMs,
  describeCountdown,
  parseTimeMs,
  type CountdownMode,
  type CountdownOptions,
  type CountdownSegment,
  type CountdownSnapshot,
  type CountdownTone,
  type TimeInput,
} from "./countdown";
export { CountdownTimer, type CountdownTimerProps } from "./countdown-timer";
export { DataTable, type DataTableColumn, type DataTableProps } from "./data-table";
export {
  ConfirmDialog,
  Dialog,
  assertActionSpecificConfirmLabel,
  isGenericConfirmLabel,
  type ConfirmDialogProps,
  type DialogProps,
} from "./dialog";
export {
  ActionError,
  ToastRegion,
  networkActionError,
  type ActionErrorValue,
} from "./action-error";
export { ErrorAlert, type ErrorAlertProps } from "./error-alert";
export { Icon, type IconName } from "./icons";
export {
  EmptyState,
  GatedContent,
  LoadingSkeleton,
  NotFoundState,
  type EmptyStateProps,
  type GatedContentProps,
  type LoadingSkeletonProps,
  type NotFoundStateProps,
  type SkeletonVariant,
} from "./states";
export { SelectField, type SelectFieldProps } from "./select-field";
export { StatusBadge, type StatusBadgeProps } from "./status-badge";
export { STATUS_DEFINITIONS, describeStatus, type KnownStatus, type StatusTone } from "./status";
export { TextField, type TextFieldProps } from "./text-field";
export {
  DiscardChangesDialog,
  UnsavedChangesGuard,
  useBeforeUnloadGuard,
  type DiscardChangesDialogProps,
} from "./unsaved-changes";
export { useFocusInvalid } from "./use-focus-invalid";
