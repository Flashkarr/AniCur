import { useEffect, useRef, useState } from "react";
import likeData from "../animations/like.json";

let lottieLoader;
const loadLottie = () => (lottieLoader ??= import("lottie-web/build/player/esm/lottie_light.min.js").then((m) => m.default));

export default function LikeHeart({ on }) {
  const box = useRef(null);
  const anim = useRef(null);
  const shown = useRef(on);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    loadLottie().then((lottie) => {
      if (!alive || !box.current) return;
      const a = lottie.loadAnimation({ container: box.current, renderer: "svg", loop: false, autoplay: false, animationData: likeData });
      a.goToAndStop(shown.current ? a.totalFrames - 1 : 0, true);
      anim.current = a;
      setReady(true);
    }).catch(() => {});
    return () => {
      alive = false;
      anim.current?.destroy();
      anim.current = null;
    };
  }, []);

  useEffect(() => {
    if (shown.current === on) return;
    shown.current = on;
    const a = anim.current;
    if (!a) return;
    a.setDirection(on ? 1 : -1);
    a.goToAndPlay(on ? 0 : a.totalFrames - 1, true);
  }, [on]);

  return (
    <span className={`like-heart${ready ? " ready" : ""}`} aria-hidden="true">
      {!ready && <span className="like-heart-glyph">{on ? "♥" : "♡"}</span>}
      <span ref={box} className="like-heart-anim" />
    </span>
  );
}
