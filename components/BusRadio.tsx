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

declare global {
  interface Window { BUS_CONFIG: unknown; BUS_DATA: unknown; __busStarted?: boolean }
}

/** The whole radio page. React lays out the parts; the engines (weather, scene, sky, player) then
 *  bring them to life, once, after the page is on screen. */
export default function BusRadio() {
  useEffect(() => {
    if (window.__busStarted) return;                     // engines start once per page load
    window.__busStarted = true;
    window.BUS_CONFIG = BUS_CONFIG;
    window.BUS_DATA = data;
    initWeather();
    initScene();
    initSky();
    initApp();
  }, []);

  return (
    <>
      <Scene />
      {/* REFERENCE ONLY: where the sun and moon are and why. Remove with .refline and refLine() in lib/engine/scene.js */}
      <p className="refline" id="refline" aria-hidden="true" />
      <TopBar />
      <Hero />
      <PlayerBar />
      <SupportLine />
      <WhatsAppButton />
      <MusicSheet />
      <TicketDialog />
      <Toast />
    </>
  );
}
