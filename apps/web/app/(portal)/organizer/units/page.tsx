import { redirect } from "next/navigation";

// Thông báo thẩm định đã gửi trước đây trỏ tới đường dẫn này; danh sách đơn vị nằm ở /organizer/units/new.
export default function OrganizerUnitsPage() {
  redirect("/organizer/units/new");
}
