import Link from "next/link";

export default function MissingContent() {
  return (
    <>
      <h1 className="text-2xl">Không tìm thấy nội dung</h1>
      <p className="mt-3 text-muted">
        Kiểm tra lại đường dẫn hoặc chọn một mục khác trên thanh điều hướng.
      </p>
      <Link
        className="mt-4 inline-flex min-h-touch items-center font-medium text-primary underline"
        href="/"
      >
        Về trang chủ
      </Link>
    </>
  );
}
