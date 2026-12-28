import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sign up | LA ESPERANZA",
};

export default function CustomerSignUpPage() {
  return (
    <main className="mx-auto flex min-h-[75vh] max-w-xl flex-col items-center justify-center px-6 pt-28 text-center">
      <h1 className="font-serif text-4xl font-semibold tracking-wide text-brand-ivory">
        Sign up
      </h1>
      <p className="mt-3 font-sans text-sm text-brand-ivory/75">Coming soon</p>
    </main>
  );
}
