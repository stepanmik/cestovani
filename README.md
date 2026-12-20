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
4. Zkopíruj `.env.example` do `.env.local` a doplň adresu projektu a veřejný klíč (anon / publishable).
5. Spusť znovu `npm run dev`. Aplikace teď chce přihlášení odkazem z e-mailu.

Veřejný klíč je určený do prohlížeče, přístup hlídají pravidla v databázi. Klíč `service_role` (secret) do aplikace ani do repozitáře **nikdy** nepatří, protože pravidla obchází.

Potvrzování e-mailů nech zapnuté: pozvánka se pozná podle adresy, takže bez něj by se za pozvaného mohl vydávat kdokoli.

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
