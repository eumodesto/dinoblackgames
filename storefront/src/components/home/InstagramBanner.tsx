import Image from "next/image";

function InstagramIcon({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} fill-none stroke-current`} strokeWidth="2" aria-hidden>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1" className="fill-current stroke-none" />
    </svg>
  );
}

export function InstagramBanner() {
  return (
    <section className="relative isolate overflow-hidden bg-black px-4 py-10 sm:py-14">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_52%_48%,rgba(218,34,48,0.16),transparent_35%),radial-gradient(circle_at_82%_50%,rgba(255,214,89,0.1),transparent_28%)]" />
      <div className="relative mx-auto grid max-w-7xl items-center gap-8 lg:grid-cols-[0.9fr_1.4fr_0.9fr] lg:gap-10">
        <div className="order-1 text-center lg:text-left">
          <p className="font-display text-3xl font-black leading-[0.98] tracking-tight text-white sm:text-4xl md:text-5xl">
            Nos siga no
            <br />
            Instagram!
          </p>
          <div className="mt-4 flex justify-center text-[#ffd659] lg:justify-start">
            <InstagramIcon className="h-9 w-9 sm:h-10 sm:w-10" />
          </div>
        </div>

        <div className="order-3 relative mx-auto aspect-[1.5] w-full max-w-[28rem] overflow-hidden sm:max-w-[32rem] lg:order-2">
          <Image
            src="/brand/instagram-feed.webp"
            alt="Mosaico de publicações da DinoBlack Games no Instagram"
            fill
            sizes="(min-width: 1024px) 512px, 100vw"
            className="object-cover object-center opacity-75 [mask-image:linear-gradient(to_bottom,transparent_0%,black_14%,black_78%,transparent_100%)] [transform:perspective(700px)_rotateY(-10deg)_rotateZ(-4deg)_scale(1.08)] transition duration-700 hover:opacity-95 hover:[transform:perspective(700px)_rotateY(-8deg)_rotateZ(-3deg)_scale(1.12)]"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-black/55 via-transparent to-black/55" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black via-black/50 to-transparent" />
        </div>

        <a
          href="https://www.instagram.com/dinoblackgames/"
          target="_blank"
          rel="noreferrer"
          className="group order-2 inline-flex min-h-16 items-center justify-center gap-3 border-2 border-black bg-[#ffd659] px-7 py-4 text-center font-mono text-base font-black uppercase tracking-tight text-black shadow-[4px_4px_0_#da2230] transition duration-150 hover:bg-[#ffe27d] hover:shadow-[6px_6px_0_#da2230] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#ffd659] lg:order-3"
        >
          <InstagramIcon className="h-7 w-7" />
          <span>Seguir agora!</span>
          <span aria-hidden className="font-black transition-transform duration-150 group-hover:translate-x-1">&gt;_</span>
        </a>
      </div>
    </section>
  );
}
