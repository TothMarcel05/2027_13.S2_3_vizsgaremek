# Okligon

Az Okligon közös munkaszervező webalkalmazás: egy helyen kezeli a csapat projektjeit, feladatait, beszélgetéseit, naptárát és fájljait.

## Mire jó?

A munka **munkaterületekre** tagolódik. Egy munkaterülethez tagok, szerepkörök és projektek tartoznak, a projekteken belül pedig feladatok. Új tagot meghívóval lehet felvenni.

## Fő funkciók

- **Áttekintés:** kezdőoldal a munkaterület aktuális állapotáról.
- **Projektek és feladatok:** projekttagok, feladatállapotok, megjegyzések, tevékenységnapló és projektértesítések.
- **Csevegés:** csoportos és közvetlen üzenetek valós időben, csatolmányokkal és olvasatlanjelzéssel.
- **Naptár:** események kezelése több nézetben, többek között napi, lista- és Gantt-nézetben.
- **Fájlok:** mappák, feltöltés, letöltés, előnézet és szerepkör szerinti megosztás.
- **Lomtár:** a törölt elemek visszaállíthatók.
- **Értesítések:** jelzés az alkalmazáson belül a fontos eseményekről.

## Fiók és biztonság

- Regisztráció, bejelentkezés és jelszó-visszaállítás.
- Kétlépcsős azonosítás helyreállító kódokkal.
- Az aktív munkamenetek listázása és visszavonása.
- Szerepkör alapú jogosultságkezelés, például *Owner*, *Admin*, *Member* és *Viewer* szerepkörrel, valamint egyedi szerepkörökkel.
- Rendszergazdai felület a felhasználók, munkamenetek, statisztikák és naplók kezeléséhez.

A felület magyar és angol nyelven, világos és sötét témával használható.

## Technológia

| Réteg | Eszközök |
|---|---|
| Backend | .NET 8 Web API, Entity Framework Core, SignalR, JWT-hitelesítés |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query |
| Adatbázis | MySQL |

## Gyors kipróbálás

A felület adatbázis és backend nélkül is kipróbálható a beépített, böngészőben futó mintaszerverrel. Ehhez a `frontend/.env` fájlban a `VITE_USE_MOCK=true` beállítás szükséges (mintája a `frontend/.env.example`).

A `frontend` mappában:

```bash
npm install
npm run dev
```

Az alkalmazás ezután a <http://localhost:5173> címen érhető el.

A teljes rendszerhez MySQL adatbázis (`database/adatbázis.sql`, mintaadatok: `database/seed.sql`), a helyi beállításokat tartalmazó `appsettings.Development.json`, futó backend és `VITE_USE_MOCK=false` kell.
