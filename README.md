# Cestování

Osobní cestovní deník s mapou světa. Zapisuješ si navštívená místa po jednotlivých cestách a aplikace z nich skládá mapu, statistiky a ohlédnutí za každým rokem.

- mapa a glóbus s trasami, každá cesta má svou barvu
- spolucestující, hodnocení, datum, poznámky a fotky
- filtry podle roku, země a lidí, přehrání cest rok po roce
- víc seznamů, sdílení s konkrétními lidmi, soukromé a veřejné cesty
- export a import CSV (i z českého Excelu), záloha a obnova v JSON

## Spuštění

Potřebuješ Node.js 22 nebo novější.

```
npm install
npm run dev
```

Bez dalšího nastavení se data ukládají jen do prohlížeče (IndexedDB). Účet ani server nejsou potřeba, ale seznamy nejde sdílet a smazáním dat prohlížeče o ně přijdeš.

## Sdílená verze se Supabase

1. Založ projekt na [supabase.com](https://supabase.com), nejlépe v regionu EU.
2. V **Project Settings → Integrations** připoj GitHub repozitář, jako pracovní složku nech `.`, vyber větev `main` a zapni **Deploy to production**. Supabase pak po každém nahrání do `main` sám provede nové soubory ze složky [`supabase/migrations`](supabase/migrations). Bez napojení na GitHub je spusť v **SQL Editoru** ručně, v pořadí podle názvu. Oba způsoby nemíchej.
3. V **Authentication → URL Configuration** nastav adresu aplikace, při vývoji `http://localhost:5173`.
4. V **Authentication** u přihlášení e-mailem vypni **Confirm email** a nastav nejmenší délku hesla na 8 znaků. Udělej to až po nasazení všech migrací.
5. Zkopíruj `.env.example` do `.env.local` a doplň adresu projektu a veřejný klíč (anon / publishable).
6. Spusť znovu `npm run dev`. Aplikace teď chce přihlášení e-mailem a heslem.

Veřejný klíč je určený do prohlížeče, přístup hlídají pravidla v databázi. Klíč `service_role` (secret) do aplikace ani do repozitáře **nikdy** nepatří, protože pravidla obchází.

Hesla spravuje Supabase Auth a ukládá jen jejich otisky. E-mail se neověřuje, proto na něm přístup nezávisí: vlastník zpřístupní seznam konkrétnímu účtu. Buď ho přidá podle e-mailu, když už účet existuje, nebo mu pošle osobní odkaz, který funguje jednou a platí 14 dní. Před přidáním podle e-mailu si ověř, že si účet založil opravdu ten, koho zveš.

Přihlašovací odkaz e-mailem je záložní možnost. Bez vlastního odesílání pošty (SMTP) ho Supabase doručí jen členům týmu projektu.

### Zapomenuté heslo

Správce nastaví dočasné heslo v **SQL Editoru** a člověk si ho po přihlášení změní. Nejdřív si ověř, že o změnu opravdu žádá majitel účtu.

```sql
update auth.users
set encrypted_password = extensions.crypt('docasne-heslo', extensions.gen_salt('bf'))
where email = 'nekdo@example.com';
```

## Nasazení na Cloudflare

1. V **Workers & Pages** založ aplikaci importem repozitáře a pojmenuj ji `cestovani`, stejně jako ve `wrangler.jsonc`.
2. Build command je `npm run build`, deploy command `npx wrangler deploy`.
3. Mezi **proměnné pro build** přidej `VITE_SUPABASE_URL` a `VITE_SUPABASE_ANON_KEY`. Bez nich by web ukládal jen do prohlížeče.
4. Výslednou adresu nastav v Supabase jako **Site URL** a `http://localhost:5173` nech mezi **Redirect URLs**.

Každé nahrání do `main` pak web samo aktualizuje. Bezpečnostní hlavičky jsou v `public/_headers`.

## Kdo co vidí

|                                         | Vlastník   | Pozvaný | Ostatní |
| --------------------------------------- | ---------- | ------- | ------- |
| Seznam, přání a veřejné cesty s fotkami | čte a mění | čte     | nic     |
| Soukromé cesty a jejich fotky           | čte a mění | nic     | nic     |
| Koho vlastník pozval                    | čte a mění | nic     | nic     |

Pravidla vynucuje Postgres (row level security), ne aplikace. Testy spouštějí skutečné schéma a ověřují každý řádek tabulky.

## Import z CSV

Jeden řádek je jedno místo. Povinné sloupce jsou `místo`, `dovolená`, `Rok`, `lat` a `lon`, na pořadí nezáleží. Nepovinné jsou `výlety`, `Order`, `Země`, `Kód země`, `S kým`, `Hodnocení`, `Od`, `Do` a `Soukromá`. Řádky bez polohy se vynechají. Cesta, která už v seznamu je (stejný název a rok), se nenačte podruhé.

## Jak je to poskládané

| Soubor                 | Co dělá                                                 |
| ---------------------- | ------------------------------------------------------- |
| `src/main.js`          | stránka, mapa na canvasu, formuláře, ohlédnutí          |
| `src/data.js`          | kontrola dat, záloha                                    |
| `src/csv.js`           | export a import CSV                                     |
| `src/countries.js`     | seznam států a mapový podklad                           |
| `src/geocode.js`       | hledání polohy podle názvu                              |
| `src/store/`           | dvě úložiště se stejným rozhraním: prohlížeč a Supabase |
| `supabase/migrations/` | tabulky, přístupová pravidla, úložiště fotek            |

```
npm test         # data, místní úložiště a přístupová práva v databázi
npm run build    # statický web ve složce dist
npm run format
```

## Známá omezení

- `src/main.js` je jeden velký soubor a čeká na rozdělení do modulů.
- Změny od ostatních se ukážou po návratu na stránku, ne okamžitě.
- Záloha neobsahuje fotky.
- Smazat účet i s daty jde zatím jen v administraci Supabase. Soubory fotek se musí smazat zvlášť.
- Fotky smazané cesty se uklízejí s krátkým zpožděním. Když stránku hned zavřeš, zůstanou v úložišti, ale uvidí je jen vlastník.
- Podklad 1 : 50 000 000 neobsahuje Tuvalu.

## Zdroje

Mapový podklad [Natural Earth](https://www.naturalearthdata.com/) z balíčku [world-atlas](https://github.com/topojson/world-atlas). Polohu míst hledá [Nominatim](https://nominatim.org/) nad daty © přispěvatelé [OpenStreetMap](https://www.openstreetmap.org/copyright). Hledaný název se přitom odešle této službě. Písma [Figtree](https://fonts.google.com/specimen/Figtree) a [Gabarito](https://fonts.google.com/specimen/Gabarito) jsou součástí aplikace.
