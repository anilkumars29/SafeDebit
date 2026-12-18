import Link from "next/link";

export default function Home() {
  return (
    <main className="flex flex-1 items-center justify-center bg-mist p-6">
      <div className="w-full max-w-md rounded-3xl bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky text-lg font-extrabold text-white">
            SD
          </div>
          <div>
            <h1 className="text-xl font-bold text-navy">SafeDebit</h1>
            <p className="text-sm text-slate-500">Prototype for Paytm Build for India</p>
          </div>
        </div>
        <div className="grid gap-3">
          <Link href="/app" className="rounded-2xl bg-sky px-5 py-4 font-semibold text-white">
            Phone app →<span className="block text-sm font-normal opacity-90">Open on iPhone, then Add to Home Screen</span>
          </Link>
          <Link href="/panel" className="rounded-2xl bg-navy px-5 py-4 font-semibold text-white">
            Control panel →<span className="block text-sm font-normal opacity-80">Open on the laptop / projector</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
