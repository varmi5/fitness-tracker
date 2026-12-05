"use client";

import Image from "next/image";
import { ArrowLeft, ArrowRight, Maximize2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import styles from "./public-home.module.css";

const examples = [
  {
    step: "01",
    title: "Log what you ate",
    description: "Tell ChatGPT what you ate or share a plate photo. It saves the meal to FitnessTrackr and shows your updated macros.",
    image: "/welcome/chatgpt-meal-log.webp",
    alt: "ChatGPT confirms a meal was logged in FitnessTrackr and shows the calories and macros.",
  },
  {
    step: "02",
    title: "See what to change",
    description: "Ask what to focus on for body recomposition. With Hevy and FitnessTrackr together, your AI compares lifting, food, and sleep in one view.",
    image: "/welcome/chatgpt-hevy-review.webp",
    alt: "ChatGPT compares Hevy workouts with FitnessTrackr nutrition and sleep in a recomp review.",
  },
  {
    step: "03",
    title: "Tweak your routine",
    description: "Pair FitnessTrackr with Hevy's official MCP so your AI can adapt workouts around soreness or gym machines and save updates back to Hevy.",
    image: "/welcome/chatgpt-hevy-routine.webp",
    alt: "A draft message in ChatGPT asks Hevy for knee recovery advice and to swap heavy squats in Lower A for knee-friendly machine exercises.",
  },
];

export function ExampleGallery() {
  const [index, setIndex] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const example = examples[index];

  function move(direction: number) {
    setIndex((current) => Math.min(examples.length - 1, Math.max(0, current + direction)));
  }

  useEffect(() => {
    if (!zoomOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setZoomOpen(false);
      else if (event.key === "ArrowLeft") move(-1);
      else if (event.key === "ArrowRight") move(1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomOpen]);

  return (
    <div
      className={styles.galleryShowcase}
      role="group"
      aria-roledescription="carousel"
      aria-label="AI assistant chat examples"
      onKeyDown={(event) => {
        if (zoomOpen) return;
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        move(event.key === "ArrowLeft" ? -1 : 1);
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
                onClick={() => setIndex(itemIndex)}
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
          <button type="button" onClick={() => move(-1)} disabled={index === 0} aria-label="Previous example">
            <ArrowLeft size={19} aria-hidden="true" />
          </button>
          <span aria-label={`Example ${index + 1} of ${examples.length}`}>{index + 1} / {examples.length}</span>
          <button type="button" onClick={() => move(1)} disabled={index === examples.length - 1} aria-label="Next example">
            <ArrowRight size={19} aria-hidden="true" />
          </button>
          <span className={styles.zoomHint}>Tap screenshot to zoom</span>
        </div>
      </div>

      <figure className={styles.phoneStage}>
        <button
          type="button"
          className={styles.phoneFrame}
          onClick={() => setZoomOpen(true)}
          aria-label={`View full size screenshot: ${example.title}`}
          onTouchStart={({ touches }) => {
            touchStart.current = { x: touches[0].clientX, y: touches[0].clientY };
          }}
          onTouchEnd={({ changedTouches }) => {
            const start = touchStart.current;
            touchStart.current = null;
            if (!start) return;
            const deltaX = changedTouches[0].clientX - start.x;
            const deltaY = changedTouches[0].clientY - start.y;
            if (Math.abs(deltaX) > 45 && Math.abs(deltaX) > Math.abs(deltaY)) {
              move(deltaX < 0 ? 1 : -1);
            }
          }}
        >
          <div className={styles.phoneScreen}>
            <Image
              src={example.image}
              alt={example.alt}
              fill
              unoptimized
              sizes="(max-width: 760px) 280px, 310px"
            />
          </div>
          <span className={styles.phoneZoomPill} aria-hidden="true">
            <Maximize2 size={13} /> Zoom
          </span>
        </button>
      </figure>

      {zoomOpen && (
        <div
          className={styles.lightboxBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label={example.title}
          onClick={() => setZoomOpen(false)}
        >
          <div className={styles.lightboxContent} onClick={(e) => e.stopPropagation()}>
            <div className={styles.lightboxBar}>
              <strong>{example.title}</strong>
              <button type="button" className={styles.lightboxClose} onClick={() => setZoomOpen(false)} aria-label="Close full-size screenshot">
                <X size={18} /> Close
              </button>
            </div>
            <div className={styles.lightboxImageWrap}>
              <Image
                src={example.image}
                alt={example.alt}
                fill
                unoptimized
                sizes="95vw"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
