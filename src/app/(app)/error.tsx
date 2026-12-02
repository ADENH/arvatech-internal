"use client";

// Error boundary for every (app) page. No error details are shown: server errors arrive here as a generic
// message plus a digest, and the details stay in the server log.
export default function AppError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main role="alert" className="flex max-w-md flex-col gap-3">
      <h1 className="text-2xl font-semibold">Terjadi kesalahan</h1>
      <p className="text-sm text-zinc-700">
        Halaman ini gagal dimuat. Coba lagi; bila masih gagal, muat ulang halaman atau hubungi admin.
      </p>
      <button
        type="button"
        onClick={() => retry()}
        className="self-start rounded bg-zinc-900 px-4 py-2 text-sm text-white hover:bg-zinc-700"
      >
        Coba lagi
      </button>
    </main>
  );
}
