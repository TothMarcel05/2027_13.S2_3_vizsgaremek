/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Forwards API calls and the chat hub to the .NET backend (the `http` launch profile) when VITE_USE_MOCK=false.
  // `npm test`: unit tests run in jsdom against the in-browser mock, never the real API.
  test: { environment: 'jsdom', include: ['src/**/*.test.ts'], env: { VITE_USE_MOCK: 'true' } },
  server: { port: 5173, proxy: { '/api': 'http://localhost:5243', '/hubs': { target: 'http://localhost:5243', ws: true } } },
})
