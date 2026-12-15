/**
 * Okligon Általános Szerződési Feltételek. Hungarian is the authoritative text; an English translation lives in
 * `termsEn.ts` and is not routed through the translator. `TERMS_VERSION` must match `TermsOfService.CurrentVersion`
 * in the backend: registration is rejected for any other version.
 */
export const TERMS_VERSION = '1.0'
export const TERMS_EFFECTIVE_DATE = '2026-12-13'
export const TERMS_TITLE = 'Általános Szerződési Feltételek (ÁSZF)'

export interface TermsSection {
  title: string
  paragraphs: string[]
  items?: string[]
}

export const TERMS_SECTIONS: TermsSection[] = [
  {
    title: '1. A szolgáltató adatai',
    paragraphs: ['Az Okligon platform üzemeltetője (a továbbiakban: Szolgáltató):'],
    items: [
      'Név: Okligon Platform (Demonstrációs üzemeltető)',
      'Székhely: 1051 Budapest, Példa utca 1.',
      'Cégjegyzékszám / nyilvántartási szám: 01-00-000000',
      'Adószám: 00000000-0-00',
      'Elektronikus elérhetőség: support@okligon.app',
      'Tárhelyszolgáltató: Okligon Cloud Hosting Kft., 1117 Budapest, Tárhely köz 2.',
    ],
  },
  {
    title: '2. Fogalmak',
    paragraphs: ['Az ÁSZF alkalmazásában:'],
    items: [
      'Platform: az Okligon webes csapatmunka- és projektkezelő alkalmazás.',
      'Felhasználó: a Platformon fiókot regisztráló természetes személy.',
      'Munkaterület: a Felhasználók által létrehozott, elkülönített együttműködési tér.',
      'Projekt: a Munkaterületen belüli feladatok, tagok és fájlok szervezeti egysége.',
      'Tartalom: a Felhasználó által feltöltött vagy létrehozott minden fájl, mappa, feladat, megjegyzés, üzenet és naptárbejegyzés.',
      'Tulajdonos: a fájlt vagy mappát feltöltő, illetve létrehozó Felhasználó.',
    ],
  },
  {
    title: '3. Az ÁSZF hatálya és elfogadása',
    paragraphs: [
      'Az ÁSZF a Szolgáltató és a Felhasználó között a Platform használatára létrejövő jogviszonyt szabályozza. A szerződés a regisztrációval, határozatlan időre jön létre.',
      'A regisztráció feltétele, hogy a Felhasználó az ÁSZF-et a regisztrációs űrlapon kifejezetten elfogadja. A Platform rögzíti az elfogadás időpontját és az elfogadott változat számát. Elfogadás nélkül fiók nem hozható létre.',
      'Az ÁSZF magyar és angol nyelven érhető el. A két nyelvi változat közötti eltérés esetén a magyar változat az irányadó. A Szolgáltató a szerződést nem iktatja külön okiratként; a mindenkor hatályos szöveg a Platformon elérhető.',
    ],
  },
  {
    title: '4. A szolgáltatás tartalma',
    paragraphs: ['A Platform egyebek mellett az alábbi funkciókat nyújtja:'],
    items: [
      'munkaterületek, projektek, feladatok és megjegyzések kezelése;',
      'szerepkör-alapú jogosultságkezelés;',
      'fájlok és mappák feltöltése, előnézete, megosztása, áthelyezése és letöltése (fájlonként legfeljebb kb. 29 MB);',
      'csevegőszobák és közvetlen üzenetek;',
      'naptár és határidő-emlékeztetők;',
      'alkalmazáson belüli, valós idejű értesítések, valamint a fiók működéséhez szükséges e-mailek.',
    ],
  },
  {
    title: '5. Regisztráció és fiókbiztonság',
    paragraphs: [
      'A Felhasználó köteles valós és naprakész adatokat megadni, jelszavát titokban tartani, és haladéktalanul jelezni, ha illetéktelen hozzáférést észlel. A fiókon keresztül végzett műveletekért a Felhasználó felel, kivéve, ha a hozzáférés neki fel nem róható okból történt.',
      'A Platform kétlépcsős azonosítás bekapcsolását és a bejelentkezett munkamenetek visszavonását is lehetővé teszi.',
      '16 év alatti személy a Platformot csak törvényes képviselője hozzájárulásával használhatja.',
    ],
  },
  {
    title: '6. A Felhasználó kötelezettségei',
    paragraphs: ['Tilos a Platformot jogszabályba ütköző módon használni, különösen:'],
    items: [
      'jogsértő, más személy szerzői, személyiségi vagy egyéb jogát sértő tartalom feltöltése vagy megosztása;',
      'kártékony kód feltöltése, a Platform biztonságának megkerülése vagy működésének zavarása;',
      'más Felhasználó zaklatása, megtévesztése vagy kéretlen üzenetekkel, értesítésekkel való elárasztása;',
      'automatizált, a szolgáltatást aránytalanul terhelő hozzáférés;',
      'más nevében, jogosulatlanul történő fellépés.',
    ],
  },
  {
    title: '7. Tartalmak, jogosultságok és szellemi tulajdon',
    paragraphs: [
      'A Tartalom jogai a Felhasználót, illetve az eredeti jogosultat illetik. A Felhasználó a Szolgáltatónak nem kizárólagos, a szolgáltatás nyújtásához szükséges mértékű (tárolás, biztonsági mentés, megjelenítés, továbbítás) felhasználási engedélyt ad.',
      'A Tulajdonos a saját fájljai és mappái felett teljes körű rendelkezési joggal bír (megtekintés, módosítás, átnevezés, áthelyezés, megosztás, jogosultságkezelés, törlés és visszaállítás) mindaddig, amíg az adott Munkaterület vagy Projekt tagja.',
      'A Munkaterület és a Projekt adminisztrátorai a szerepköröknek megfelelően hozzáférhetnek a közösen használt Tartalomhoz, kezelhetik a tagokat és a jogosultságokat.',
      'A Platform szoftvere, arculata és megnevezése a Szolgáltató, illetve a jogosultak szellemi alkotása; azok a Szolgáltató engedélye nélkül nem használhatók fel.',
    ],
  },
  {
    title: '8. Törlés, lomtár és megőrzés',
    paragraphs: [
      'A törölt elemek a lomtárba kerülnek, ahonnan 30 napig visszaállíthatók; ezt követően véglegesen törölhetők. A véglegesen törölt adat nem állítható helyre.',
      'A Felhasználó a fontos Tartalmairól saját biztonsági másolatot köteles készíteni.',
    ],
  },
  {
    title: '9. Értesítések',
    paragraphs: [
      'A Platform értesítést küld a fiókot vagy a hozzáférést érintő eseményekről (meghívás, szerepkör-változás, feladat-hozzárendelés, fájl- vagy mappamegosztás), az új csevegőüzenetekről, a közelgő határidőkről, valamint a Projekt erre jogosult tagjai által küldött körüzenetekről. A csevegőszobák értesítései szobánként némíthatók.',
    ],
  },
  {
    title: '10. Adatkezelés',
    paragraphs: [
      'A Szolgáltató a személyes adatokat az Európai Parlament és a Tanács (EU) 2016/679 rendelete (GDPR) és a 2011. évi CXII. törvény (Infotv.) szerint kezeli. A Platform a fiók működtetéséhez többek között a felhasználónevet, az e-mail-címet, a jelszó visszafejthetetlen kivonatát, a munkamenet- és naplóadatokat, valamint a Felhasználó által megadott Tartalmat kezeli.',
      'Az adatkezelés részletes szabályait (jogalapok, megőrzési idők, adatfeldolgozók) a külön Adatkezelési tájékoztató tartalmazza, amely a Platformon és a support@okligon.app címen kérhető.',
      'A Felhasználó kérheti adataihoz való hozzáférést, azok helyesbítését, törlését vagy kezelésének korlátozását, tiltakozhat az adatkezelés ellen, és panasszal fordulhat a Nemzeti Adatvédelmi és Információszabadság Hatósághoz (NAIH).',
    ],
  },
  {
    title: '11. Rendelkezésre állás és felelősség',
    paragraphs: [
      'A Szolgáltató törekszik a folyamatos és biztonságos működésre, de nem szavatolja a megszakítás- és hibamentességet. Karbantartás, hibaelhárítás vagy vis maior miatt a szolgáltatás átmenetileg szünetelhet.',
      'A Szolgáltató a jogszabály által megengedett mértékig kizárja a felelősségét a közvetett károkért és az elmaradt haszonért. Ez a korlátozás nem vonatkozik a szándékosan okozott, továbbá az emberi életet, testi épséget vagy egészséget megkárosító szerződésszegésért való felelősségre, és nem érinti a fogyasztókat megillető kötelező jogokat.',
      'A Határidő-emlékeztetők és egyéb értesítések kényelmi szolgáltatások; elmaradásuk nem mentesíti a Felhasználót a határidők betartása alól.',
    ],
  },
  {
    title: '12. A szerződés megszűnése, fiók felfüggesztése',
    paragraphs: [
      'A Felhasználó a fiókját bármikor megszüntetheti a fiókbeállításokban vagy a Szolgáltatónak küldött kérelemmel.',
      'A fiók törlésekor a Felhasználó személyes adatai és a megmaradó Tartalom véglegesen törlődnek, a jogszabályi megőrzési kötelezettségek kivételével.',
      'A Szolgáltató az ÁSZF súlyos vagy ismételt megsértése, illetve biztonsági kockázat esetén a fiókot felfüggesztheti vagy a szerződést azonnali hatállyal felmondhatja, erről a Felhasználót értesítve.',
    ],
  },
  {
    title: '13. Az ÁSZF módosítása',
    paragraphs: [
      'A Szolgáltató jogosult az ÁSZF-et módosítani. A módosításról a hatálybalépés előtt legalább 15 nappal a Platformon tájékoztatja a Felhasználókat. Ha a Felhasználó a módosítást nem fogadja el, a szerződést díjmentesen megszüntetheti.',
    ],
  },
  {
    title: '14. Panaszkezelés, jogviták és irányadó jog',
    paragraphs: [
      'A panaszok az 1. pontban megadott elérhetőségen nyújthatók be; a Szolgáltató 30 napon belül érdemben válaszol.',
      'Fogyasztó a lakóhelye szerint illetékes békéltető testülethez fordulhat, illetve fogyasztóvédelmi hatósági eljárást kezdeményezhet.',
      'Az ÁSZF-re a magyar jog, különösen a Polgári Törvénykönyvről szóló 2013. évi V. törvény és az elektronikus kereskedelmi szolgáltatásokról szóló 2001. évi CVIII. törvény irányadó.',
    ],
  },
]
