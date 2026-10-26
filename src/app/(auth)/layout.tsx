import { PRODUCT_NAME, PRODUCT_TAGLINE } from "@/lib/brand";
import { Logo } from "@/components/shell/logo";
import { CheckCircle2 } from "lucide-react";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(480px,560px)]">
      <aside className="relative hidden overflow-hidden bg-[#203f37] p-12 text-[#eef3f0] lg:flex lg:flex-col lg:justify-between">
        <div className="flex items-center gap-2.5">
          <Logo className="h-8 w-8" inverted />
          <span className="text-lg font-semibold tracking-tight">{PRODUCT_NAME}</span>
        </div>
        <div className="max-w-md">
          <p className="text-[28px] leading-tight font-semibold tracking-tight">{PRODUCT_TAGLINE}</p>
          <ul className="mt-8 space-y-3.5 text-[15px] text-[#c9d9d2]">
            {[
              "Customers, tasks and appointments that stay connected",
              "Students, workers and rent — see all your money flow",
              "Bring your Excel lists in with a guided import",
              "Your team sees exactly what they need, nothing more",
            ].map((t) => (
              <li key={t} className="flex gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#8fc2ad]" aria-hidden />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-sm text-[#9db7ac]">Made for small businesses that have outgrown spreadsheets.</p>
      </aside>
      <main className="flex flex-col justify-center px-5 py-10 sm:px-10">
        <div className="mx-auto w-full max-w-[400px]">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <Logo className="h-8 w-8" />
            <span className="text-lg font-semibold tracking-tight">{PRODUCT_NAME}</span>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
