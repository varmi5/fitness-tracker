"use client";

import Image from "next/image";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import styles from "./public-home.module.css";

const examples = [
  {
    step: "01",
    title: "Log what you ate",
    description: "Tell ChatGPT what you ate or share a plate photo. It saves the meal to FitnessTrackr and shows your updated macros.",
    image: "/welcome/chatgpt-meal-log.webp",
    width: 628,
    height: 1280,
    alt: "ChatGPT confirms a meal was logged in FitnessTrackr and shows the calories and macros.",
  },
  {
    step: "02",
    title: "See what to change",
    description: "Ask what to focus on for body recomposition. With Hevy and FitnessTrackr together, your AI compares lifting, food, and sleep in one view.",
    image: "/welcome/chatgpt-hevy-review.webp",
    width: 624,
    height: 1280,
    alt: "ChatGPT compares Hevy workouts with FitnessTrackr nutrition and sleep in a recomp review.",
  },
  {
    step: "03",
    title: "Track strength progress",
    description: "Tag FitnessTrackr and Hevy in the same chat to pull strength milestones, weekly frequency, and lift progression straight from your data.",
    image: "/welcome/chatgpt-hevy-routine.webp",
    width: 588,
    height: 1281,
    alt: "ChatGPT checks both Hevy and FitnessTrackr to show recent strength sessions, weekly frequency, and dip and low row progress.",
  },
];

export function ExampleGallery() {
  const [index, setIndex] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  function scrollToIndex(target: number) {
    const next = Math.min(examples.length - 1, Math.max(0, target));
    setIndex(next);
    const el = trackRef.current;
    if (!el) return;
    el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
  }

  function handleTrackScroll() {
    if (rafRef.current != null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const el = trackRef.current;
      if (!el || el.clientWidth <= 0) return;
      const snapped = Math.round(el.scrollLeft / el.clientWidth);
      if (snapped >= 0 && snapped < examples.length) {
        setIndex(snapped);
      }
    });
  }

  return (
    <div
      className={styles.galleryShowcase}
      role="group"
      aria-roledescription="carousel"
      aria-label="AI assistant chat examples"
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        scrollToIndex(index + (event.key === "ArrowLeft" ? -1 : 1));
      }}
    >
      <div className={styles.exampleSelectorCol}>
        <div className={styles.exampleTabs}>
          {examples.map((item, itemIndex) => {
            const active = itemIndex === index;
            return (
              <button
                key={item.step}
                type="button"
                className={`${styles.exampleTab} ${active ? styles.exampleTabActive : ""}`}
                aria-pressed={active}
                onClick={() => scrollToIndex(itemIndex)}
              >
                <span className={styles.exampleStep}>{item.step}</span>
                <span className={styles.exampleTabBody}>
                  <strong>{item.title}</strong>
                  {active && <span>{item.description}</span>}
                </span>
              </button>
            );
          })}
        </div>

        <div className={styles.galleryControls}>
          <button type="button" onClick={() => scrollToIndex(index - 1)} disabled={index === 0} aria-label="Previous example">
            <ArrowLeft size={19} aria-hidden="true" />
          </button>
          <span aria-label={`Example ${index + 1} of ${examples.length}`}>{index + 1} / {examples.length}</span>
          <button type="button" onClick={() => scrollToIndex(index + 1)} disabled={index === examples.length - 1} aria-label="Next example">
            <ArrowRight size={19} aria-hidden="true" />
          </button>
          <span className={styles.swipeHint}>Swipe left or right</span>
        </div>
      </div>

      <div className={styles.phoneStage}>
        <div
          ref={trackRef}
          className={styles.phoneTrack}
          onScroll={handleTrackScroll}
          aria-label="Chat screenshot slider"
        >
          {examples.map((item) => (
            <figure key={item.step} className={styles.phoneSlide}>
              <div className={styles.phoneFrame}>
                <div className={styles.phoneScreen}>
                  <Image
                    src={item.image}
                    alt={item.alt}
                    width={item.width}
                    height={item.height}
                    unoptimized
                    sizes="(max-width: 760px) 272px, 288px"
                  />
                </div>
              </div>
            </figure>
          ))}
        </div>

        <div className={styles.phoneDots} role="tablist" aria-label="Select chat example">
          {examples.map((item, itemIndex) => {
            const active = itemIndex === index;
            return (
              <button
                key={item.step}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`Example ${itemIndex + 1}: ${item.title}`}
                className={`${styles.phoneDot} ${active ? styles.phoneDotActive : ""}`}
                onClick={() => scrollToIndex(itemIndex)}
              >
                <span className={styles.phoneDotBar} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
