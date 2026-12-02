"use client";

// Last-resort boundary (errors in the root layout). It replaces the root layout, so it renders its own
// document with inline styles (global CSS is not loaded here). No error details are shown.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="id">
      <body style={{ margin: 0, fontFamily: "Arial, Helvetica, sans-serif", background: "#fafafa", color: "#18181b" }}>
        <title>Terjadi kesalahan - Arvatech Internal</title>
        <main role="alert" style={{ maxWidth: "28rem", margin: "0 auto", padding: "4rem 1rem" }}>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 600, margin: "0 0 0.75rem" }}>Terjadi kesalahan</h1>
          <p style={{ fontSize: "0.875rem", margin: "0 0 1rem" }}>
            Aplikasi gagal dimuat. Coba lagi; bila masih gagal, muat ulang halaman atau hubungi admin.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              background: "#18181b", color: "#fff", border: 0, borderRadius: "0.25rem",
              padding: "0.5rem 1rem", fontSize: "0.875rem", cursor: "pointer",
            }}
          >
            Coba lagi
          </button>
        </main>
      </body>
    </html>
  );
}
