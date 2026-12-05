'use client';

import { useEffect } from 'react';
import { BUS_CONFIG } from '@/lib/config';
import data from '@/lib/data.json';
import { initWeather } from '@/lib/engine/weather';
import { initScene } from '@/lib/engine/scene';
import { initSky } from '@/lib/engine/sky';
import { initApp } from '@/lib/engine/app';
import Scene from './scene/Scene';
import TopBar from './header/TopBar';
import Hero from './hero/Hero';
import PlayerBar from './player/PlayerBar';
import MusicSheet from './player/MusicSheet';
import TicketDialog from './ticket/TicketDialog';
import { SupportLine, WhatsAppButton, Toast } from './support/Support';
import type { Contact } from '@/lib/site-meta';

declare global {
  interface Window { BUS_CONFIG: unknown; BUS_DATA: unknown; __busStarted?: boolean }
}

/** The whole radio page. React lays out the parts; the engines (weather, scene, sky, player) then
 *  bring them to life, once, after the page is on screen. */
export default function BusRadio({ support, apiBase = '' }: { support: Contact; apiBase?: string }) {
  useEffect(() => {
    if (window.__busStarted) return;                     // engines start once per page load
    window.__busStarted = true;
    window.BUS_CONFIG = { ...BUS_CONFIG, apiBase, support: { ...BUS_CONFIG.support, ...support } };
    window.BUS_DATA = data;
    initWeather();
    initScene();
    initSky();
    initApp();
  }, []);

  return (
    <>
      <Scene />
      <TopBar />
      <Hero />
      <PlayerBar />
      <SupportLine email={support.email} phone={support.phone} tel={support.tel} />
      {support.whatsapp ? <WhatsAppButton whatsapp={support.whatsapp} text={BUS_CONFIG.support.whatsappText} /> : null}
      <MusicSheet />
      <TicketDialog />
      <Toast />
    </>
  );
}
