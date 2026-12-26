// Print pages live outside the app shell. Every page checks sign-in and permission itself.
export default function PrintLayout({ children }: { children: React.ReactNode }) {
  return <main className="min-h-dvh overflow-x-auto bg-surface-3 p-4 print:min-h-0 print:overflow-visible print:bg-white print:p-0">{children}</main>;
}
