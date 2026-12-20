import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { BrandMark } from "../ui";

interface ScrollExpandMediaProps {
  mediaType?: "video" | "image";
  mediaSrc: string;
  posterSrc?: string;
  bgImageSrc: string;
  title?: string;
  date?: string;
  scrollToExpand?: string;
  textBlend?: boolean;
  children?: ReactNode;
}

/**
 * A scroll-driven hero contained to its own section. It never captures global
 * wheel/touch events, so the page remains normally scrollable and keyboard
 * users are not trapped.
 */
export default function ScrollExpandMedia({
  mediaType = "image",
  mediaSrc,
  posterSrc,
  bgImageSrc,
  title,
  date,
  scrollToExpand,
  textBlend = false,
  children,
}: ScrollExpandMediaProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [isSmallScreen, setIsSmallScreen] = useState(false);
  const shouldReduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end end"],
  });

  useEffect(() => {
    const screenQuery = window.matchMedia("(max-width: 639px)");
    const updateScreenSize = () => setIsSmallScreen(screenQuery.matches);
    updateScreenSize();
    screenQuery.addEventListener("change", updateScreenSize);
    return () => screenQuery.removeEventListener("change", updateScreenSize);
  }, []);

  const mediaWidth = useTransform(
    scrollYProgress,
    [0, 0.82],
    isSmallScreen ? [238, 980] : [420, 1240],
  );
  const mediaHeight = useTransform(
    scrollYProgress,
    [0, 0.82],
    isSmallScreen ? [230, 560] : [380, 660],
  );
  const mediaRadius = useTransform(scrollYProgress, [0, 0.82], [22, 12]);
  const backgroundOpacity = useTransform(scrollYProgress, [0, 0.82], [0.76, 0.35]);

  return (
    <section
      ref={sectionRef}
      data-testid="scroll-expansion-section"
      aria-label="EcoLearn AI introduction"
      className={`relative bg-[#0C241B] ${shouldReduceMotion ? "min-h-[100svh]" : "h-[170svh]"}`}
    >
      <div className="sticky top-0 h-[100svh] min-h-[600px] overflow-hidden bg-[#0C241B]">
        <motion.img
          src={bgImageSrc}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover"
          style={{ opacity: shouldReduceMotion ? 0.52 : backgroundOpacity }}
          draggable={false}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0C241B]/50 via-[#0C241B]/45 to-[#0C241B]/95" />
        <div className="absolute inset-0 bg-[#0C241B]/25" />

        <header className="absolute left-4 right-4 top-5 z-20 mx-auto flex max-w-7xl items-center justify-between gap-4 sm:left-8 sm:right-8 sm:top-7">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <BrandMark size={isSmallScreen ? 32 : 40} />
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-white sm:text-base">EcoLearn AI</p>
              <p className="hidden text-xs text-[#D3E1D8] sm:block">MNUC · Education for Sustainable Development</p>
            </div>
          </div>
          <span className="shrink-0 rounded-full border border-white/25 bg-[#0C241B]/65 px-2 py-1.5 text-[10px] font-medium text-white backdrop-blur sm:px-3 sm:text-xs">
            Illustrative demo
          </span>
        </header>

        <div className="absolute inset-0 z-10">
          <motion.div
            data-testid="scroll-expansion-media"
            className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 overflow-hidden border border-white/25 bg-[#143628]/60 shadow-[0_32px_120px_rgba(0,0,0,0.45)]"
            style={{
              top: isSmallScreen ? "28%" : "39%",
              width: shouldReduceMotion ? "min(92vw, 1120px)" : mediaWidth,
              height: shouldReduceMotion
                ? isSmallScreen ? "min(43svh, 360px)" : "min(58svh, 560px)"
                : mediaHeight,
              maxWidth: "92vw",
              maxHeight: isSmallScreen ? "min(48svh, 380px)" : "66svh",
              borderRadius: shouldReduceMotion ? 12 : mediaRadius,
            }}
          >
            {mediaType === "video" ? (
              <video
                src={mediaSrc}
                poster={posterSrc}
                autoPlay
                muted
                loop
                playsInline
                preload="metadata"
                aria-label={title || "EcoLearn sustainability preview"}
                className="h-full w-full object-cover"
              />
            ) : (
              <img
                src={mediaSrc}
                alt={title ? `Illustrative stock image for ${title}` : "Illustrative sustainability landscape"}
                className="h-full w-full object-cover"
                draggable={false}
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#0C241B]/85 via-[#0C241B]/20 to-[#0C241B]/10" />
            <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 text-left sm:inset-x-7">
              {date ? (
                <p className="mb-2 text-[10px] font-semibold tracking-[0.16em] text-[#F6B384] sm:text-xs">
                  {date}
                </p>
              ) : null}
              {title ? (
                <h1 className={`max-w-3xl font-display text-3xl font-bold leading-tight text-white sm:text-5xl ${textBlend ? "mix-blend-screen" : ""}`}>
                  {title}
                </h1>
              ) : null}
            </div>
          </motion.div>
        </div>

        {children ? (
          <div className="absolute bottom-3 left-3 right-3 z-30 mx-auto max-w-5xl sm:bottom-6 sm:left-8 sm:right-8">
            {scrollToExpand ? (
              <p className="mb-2 hidden text-center text-[11px] font-medium text-white/85 min-[380px]:block sm:text-xs">{scrollToExpand}</p>
            ) : null}
            {children}
          </div>
        ) : null}
      </div>
    </section>
  );
}
