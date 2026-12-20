import styles from "./river-scene.module.css";

// Sông Hàn, cầu Rồng và máy bay giấy. Giữ hình trong luồng trên màn hình nhỏ.
// Máy bay giấy bay nhẹ, vệt bay chạy và hai ngôi sao lấp lánh; tắt khi giảm chuyển động.
export function RiverScene() {
  return (
    <svg aria-hidden="true" viewBox="0 0 560 360" className="w-full" fill="none">
      <circle cx="393" cy="148" r="80" fill="#ffdb83" />
      <path
        fill="white"
        d="M33 136q5-18 28-14 15-41 51-9 29-2 34 23zM420 68q6-15 23-12 22-37 52 0 18-1 22 12z"
      />
      <path
        fill="#c4e4fc"
        d="M0 263Q61 180 111 203T246 182Q292 140 342 171T462 164Q526 113 560 145V300H0Z"
      />
      <path fill="#91c6f7" d="M0 269Q148 203 209 230T354 218Q405 192 469 197L560 161V295H0Z" />
      <g fill="#548de2">
        <path d="M40 282v-50h26v-17h23v67m26 0v-86l32-11v97m10 0v-56h23v56m198 0v-77h28v77m14 0v-84q17-60 33 0v84m15 0v-55h44v55m12 0v-88h24v88" />
        <path d="M185 283v-74h22v-35h31v109m29 0v-44h35v44m12 0v-74h51v74" fill="#386fc7" />
      </g>
      <path
        d="M126 203v38m10-41v34m83-48v36m9-36v26m164 4v29m45-49v45m100-33v37"
        stroke="#bbdefd"
        strokeDasharray="5 5"
        strokeWidth="5"
      />
      <path fill="#a6d9fc" d="M0 282h560v78H0z" />
      <path
        d="M0 300h560m-490 21h64m23 0h14m189 14h55m16 0h25m-12-25h45M202 348h64"
        stroke="white"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <g stroke="#173a83" strokeWidth="8">
        <path d="M0 277h560M66 279v18m148-18v18m155-18v18m132-18v18" />
      </g>
      <path
        d="M0 273Q22 270 66 231T214 261Q289 127 369 261Q437 194 501 256"
        stroke="#e58922"
        strokeWidth="13"
      />
      <path
        d="M0 270Q22 267 66 228T214 258Q289 124 369 258Q437 191 501 253"
        stroke="#ffcc4d"
        strokeWidth="10"
      />
      <path
        d="M0 274Q36 220 66 260T214 229Q289 314 369 229Q437 284 501 245"
        stroke="#ffb733"
        strokeWidth="7"
      />
      <path fill="#ffca42" d="m485 251-16-30 20 9-7-21 28 20 31 6-3 12-21 2 17 8-4 6-30-5z" />
      <circle cx="511" cy="237" r="3" fill="#173a83" />
      <path d="M0 269h560" stroke="#244d9f" strokeWidth="5" />
      <path
        className={styles.trail}
        d="M38 178C173 178 240 78 181 77S168 207 300 89"
        stroke="#1d4ed8"
        strokeDasharray="5 8"
        strokeLinecap="round"
        strokeWidth="3"
      />
      <g className={styles.plane}>
        <path fill="#1e40af" d="m257 58 146-41-79 110-15-44z" />
        <path fill="#609ffd" d="m309 83 94-66-76 76-3 34z" />
        <path fill="#1d4ed8" d="m319 87 84-70-39 93z" />
      </g>
      <path
        className={styles.sparkle}
        d="m119 61 5-14 5 14 14 5-14 5-5 14-5-14-14-5zm355 62 4-10 4 10 10 4-10 4-4 10-4-10-10-4z"
        fill="#ffb733"
      />
    </svg>
  );
}
