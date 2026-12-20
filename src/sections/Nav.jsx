import { useState, useEffect, useRef, useId } from 'react';
import AuthService from '../auth/AuthService.js';

// Уже вошедшему гостю показываем ссылку на профиль вместо повторного «войти».
// Не залогинен — открывает вход поверх текущей страницы, а не уводит на
// отдельный /auth (по прямому запросу пользователя).
function AccountLink({ loggedIn, onClick, onRequestAuth, tx }) {
  if (loggedIn) {
    return (
      <a href="/profile" className="nav__profile u-glare" onClick={onClick} aria-label={tx.navProfile}>
        <span className="nav__tg-label">{tx.navProfile}</span>
      </a>
    );
  }
  return (
    <button
      type="button"
      className="nav__tg u-glare"
      onClick={() => { onClick?.(); onRequestAuth(); }}
      aria-label={tx.navLoginTg}
    >
      <span className="nav__tg-label">{tx.navLoginTg}</span>
    </button>
  );
}

// Hover всех кликабельных элементов шапки — общий .u-glare (единый язык
// сайта, см. index.css §«Единый язык hover'ов»), отдельного nav__shimmer
// больше нет.
// Редизайн 2026-07-07 (ветка redesign-scroll-v1): fixed-шапка сверху вместо
// левого сайдбара. Ссылки — обычные href="#id" (работают через
// scroll-behavior:smooth + scroll-margin-top на секциях в index.css), никакой
// index-навигации через App.jsx больше нет — активного «текущая страница»
// состояния тоже нет (в макете владельца ссылки не подсвечиваются).
export default function Nav({hasReviews, tx, lang, onLangToggle, onRequestAuth }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const burgerRef = useRef(null);
  const menuId = useId();
  const [, setAuthTick] = useState(0);
  useEffect(() => {
    const sync = () => setAuthTick(tick => tick + 1);
    window.addEventListener('cpjc-auth-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('cpjc-auth-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  // Not cached in state — read fresh on every render so it picks up a login
  // that just happened in AuthModal (which re-renders this via App.jsx's
  // authOpen state closing) without needing a page reload.
  const loggedIn = AuthService.isAuthenticated();
  // Ссылка в админку видна только админам; сервер всё равно проверяет роль
  // на каждом запросе — скрытие здесь только чтобы не смущать гостей.
  const isAdmin = ['admin','editor','host'].includes(AuthService.getCurrentUser()?.role);

  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = event => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        burgerRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const close = () => setMenuOpen(false);

  return (
    <>
      <nav className="nav">
        <a href="#hero" className="nav__logo" aria-label="The Cat's Pajamas Club">
          <img src="/uploads/logo-wordmark.svg" alt="Пижама Кота" className="nav__logo-img" />
        </a>

        <div className="nav__links">
          <a href="#about"    className="nav__link u-glare">{tx.navAbout}</a>
          <a href="#team"     className="nav__link u-glare">{tx.navTeam}</a>
          <a href="#events"   className="nav__link u-glare">{tx.navEvents}</a>
          {hasReviews&&<a href="#reviews"   className="nav__link u-glare">{lang==='en'?'Reviews':'Отзывы'}</a>}
          {/* «Полка» скрыта — в разработке (решение владельца 2026-07-05) */}
          <a href="#contacts" className="nav__link u-glare">{tx.navContacts}</a>
        </div>

        {isAdmin && (
          <a href="/admin" className="nav__admin u-glare" aria-label={tx.navAdmin}>
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3" />
              <path d="M2 14h4M10 8h4M18 16h4" />
            </svg>
            {tx.navAdmin}
          </a>
        )}

        <div className="nav__actions">
          <AccountLink loggedIn={loggedIn} onRequestAuth={onRequestAuth} tx={tx} />
          <button className="nav__lang u-glare" onClick={onLangToggle}>{tx.langBtn}</button>
          <a href="/booking" className="nav__cta u-glare">{tx.heroCta}</a>
        </div>

        <button
          className={`nav__burger${menuOpen ? ' nav__burger--open' : ''}`}
          onClick={() => setMenuOpen(v => !v)}
          ref={burgerRef}
          type="button"
          aria-expanded={menuOpen}
          aria-controls={menuId}
          aria-label={menuOpen ? "Закрыть меню" : "Открыть меню"}
        >
          <span /><span /><span />
        </button>
      </nav>

      <div id={menuId} className={`nav__mobile${menuOpen ? ' nav__mobile--open' : ''}`} inert={menuOpen ? undefined : ''} aria-hidden={!menuOpen}>
        <a href="#about"    className="nav__mobile-link u-glare" onClick={close}>{tx.navAbout}</a>
        <a href="#team"     className="nav__mobile-link u-glare" onClick={close}>{tx.navTeam}</a>
        <a href="#events"   className="nav__mobile-link u-glare" onClick={close}>{tx.navEvents}</a>
        {hasReviews&&<a href="#reviews"   className="nav__mobile-link u-glare" onClick={close}>{lang==='en'?'Reviews':'Отзывы'}</a>}
        {/* «Полка» скрыта — в разработке (решение владельца 2026-07-05) */}
        <a href="#contacts" className="nav__mobile-link u-glare" onClick={close}>{tx.navContacts}</a>
        {isAdmin && (
          <a href="/admin" className="nav__mobile-link nav__mobile-link--admin u-glare" onClick={close}>
            {tx.navAdmin}
          </a>
        )}
        <div className="nav__mobile-actions">
          <AccountLink loggedIn={loggedIn} onClick={close} onRequestAuth={onRequestAuth} tx={tx} />
          <button className="nav__lang u-glare" onClick={() => { onLangToggle(); close(); }}>{tx.langBtn}</button>
          <a href="/booking" className="nav__cta u-glare" onClick={close}>{tx.heroCta}</a>
        </div>
      </div>
    </>
  );
}
