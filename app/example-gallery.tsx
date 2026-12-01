"use client";

import Image from "next/image";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useRef, useState } from "react";
import styles from "./public-home.module.css";

const examples = [
  {
    title: "Log what you ate",
    description: "Tell ChatGPT what you ate. It adds the meal to FitnessTrackr and shows your updated totals.",
    image: "/welcome/chatgpt-meal-log.webp",
    alt: "ChatGPT confirms a meal was logged in FitnessTrackr and shows the calories and macros.",
  },
  {
    title: "See what to change",
    description: "Ask what to focus on for recomp. With Hevy and FitnessTrackr in the same chat, ChatGPT can look at your lifting, food and sleep together.",
    image: "/welcome/chatgpt-hevy-review.webp",
    alt: "ChatGPT compares Hevy workouts with FitnessTrackr nutrition and sleep in a recomp review.",
  },
  {
    title: "Tweak your routine",
    description: "Ask Hevy in ChatGPT to adapt a workout to the equipment at your gym.",
    image: "/welcome/chatgpt-hevy-routine.webp",
    alt: "A draft message in ChatGPT asks Hevy to adapt an upper-body workout to the equipment at the gym.",
  },
];

export function ExampleGallery() {
  const [index, setIndex] = useState(0);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const example = examples[index];

  function move(direction: number) {
    setIndex(current => Math.min(examples.length - 1, Math.max(0, current + direction)));
  }

  return (
    <div
      className={styles.carousel}
      role="group"
      aria-roledescription="carousel"
      aria-label="ChatGPT examples"
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        move(event.key === "ArrowLeft" ? -1 : 1);
      }}
    >
      <figure>
        <div
          className={styles.screenshot}
          data-example={index}
          onTouchStart={({ touches }) => { touchStart.current = { x: touches[0].clientX, y: touches[0].clientY }; }}
          onTouchEnd={({ changedTouches }) => {
            const start = touchStart.current;
            touchStart.current = null;
            if (!start) return;
            const deltaX = changedTouches[0].clientX - start.x;
            const deltaY = changedTouches[0].clientY - start.y;
            if (Math.abs(deltaX) > 45 && Math.abs(deltaX) > Math.abs(deltaY)) move(deltaX < 0 ? 1 : -1);
          }}
        >
          <Image src={example.image} alt={example.alt} fill unoptimized sizes="(max-width: 700px) 100vw, 440px" />
        </div>
        <figcaption aria-live="polite" aria-atomic="true">
          <h3>{example.title}</h3>
          <p>{example.description}</p>
        </figcaption>
      </figure>
      <div className={styles.galleryControls}>
        <button type="button" onClick={() => move(-1)} disabled={index === 0} aria-label="Previous example">
          <ArrowLeft size={19} aria-hidden="true" />
        </button>
        <span aria-label={`Example ${index + 1} of ${examples.length}`}>{index + 1} / {examples.length}</span>
        <button type="button" onClick={() => move(1)} disabled={index === examples.length - 1} aria-label="Next example">
          <ArrowRight size={19} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
