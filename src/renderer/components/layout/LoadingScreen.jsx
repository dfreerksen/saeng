import { useLayoutEffect, useRef } from 'react';
import { useI18nT } from '../../js/i18nContext.js';

export default function LoadingScreen({ fadingOut, onExited }) {
  const t = useI18nT();
  const ref = useRef(null);

  // The fade only runs if the screen was already drawn before it was told to
  // fade out. When the startup data arrives before that first paint there is no
  // transition, so transitionend would never come and the app would stay hidden
  // behind an invisible loading screen. Leave straight away instead.
  useLayoutEffect(() => {
    if (!fadingOut) return;
    // getAnimations() applies the pending styles first, so a fade that is going
    // to run (including one still in its delay) is always listed.
    const fading = ref.current.getAnimations().some((animation) => animation.transitionProperty === 'opacity');
    if (!fading) onExited?.();
  }, [fadingOut, onExited]);

  return (
    <div
      ref={ref}
      className={`app app-loading d-flex flex-column align-items-center justify-content-center vh-100${fadingOut ? ' app-loading-exit' : ''}`}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && e.propertyName === 'opacity') onExited?.();
      }}
    >
      <img src="images/loading.svg" className="app-loading-logo" alt="" />
      <div className="spinner-border text-primary" role="status">
        <span className="visually-hidden">{t('common.loading')}</span>
      </div>
    </div>
  );
}
