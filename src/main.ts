import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';
import { language } from './lib/i18n/index.ts';
import { app } from './lib/state/app.svelte.ts';

document.documentElement.lang = language;
mount(App, { target: document.getElementById('app')! });
void app.start();
