# Strelice – arrow puzzle (PWA za Android mobitel i tablet)

Logička igra: ploča je puna isprepletenih strelica (polilinija). Dodirni strelicu –
ako je put od njezina vrha do ruba slobodan, izmigolji van kao zmija po vlastitoj
putanji. Ako je put blokiran, gubiš život. Cilj: očistiti ploču.

## Načini igre

| Način | Opis |
| --- | --- |
| **Ravno** | segmenti samo vodoravno / okomito, zavoji od 90° |
| **Koso** | uz to i dijagonalni segmenti (zavoji 45° / 90°); dijagonale se ne smiju križati |
| **Kocka** | strelice po 6 površina kocke, tijela smiju prelaziti preko bridova. Izlaz je *tangencijalan*: zraka ide po licu na kojem je vrh, a na bridu strelica odleti s kocke ravno van. Kocka se okreće prstom. |
| **Dvije kocke** | dvije kocke različitih veličina koje se diraju (manja stoji na licu veće) ili sijeku (preko brida ili vrha). Na vanjskom bridu strelica odleti, a kad naiđe na zid druge kocke, penje se uz njega i odleti na njegovu bridu. Veličina prve kocke raste od 8×8 do 14×14. |
| **Kugla** | strelice po kugli, po meridijanima i paralelama. Granice dijele kuglu na 12 područja; zraka staje na granici i strelica odleti po tangenti. Na razini 1 granice su pravilne (6 meridijana svakih 60°, ekvator, polarni krugovi na ±60°), a s razinom sve više vijugaju. Polarne kape su prazne. |

Razine se generiraju proceduralno (seed = način + broj razine), pa se ništa ne
sprema osim napretka. 200 razina u četiri kategorije po 50: Teško → Vrlo teško →
Ekspert → Majstor (do 40×40). Svaka razina je rješiva po konstrukciji (*reverse generation*)
i dodatno provjerena solverom u testovima.

Težina se mjeri i namješta: generator napravi nekoliko kandidata, strelice
postavlja tako da blokiraju što više slobodnih strelica (*interlock*), okreće
ih dok ploča ne dosegne ciljanu ocjenu težine i uzme najbolju. Na razinama Ekspert i
Majstor praznine se dodatno pune strelicama čiji je izlaz blokiran (popunjenost
do 90 %), uz provjeru rješivosti za svaku. Ocjena je
prosjek (preostale + 1) / (slobodne + 1) kroz cijelu igru. Mjerenje:
`node tools/analyze.mjs`.

Kocka i kugla imaju vlastitu gradaciju: lice kocke raste od 12×12 do 22×22
(kugla proporcionalno), a dio strelica („prelaznici”, od 20 % do 80 % po kategoriji)
namjerno vodi tijelo prema najbližem bridu (granici) i preko njega, pa i preko
više bridova. Generator pazi i da barem otprilike četvrtina blokiranih strelica
ima blokadu s vrhom na drugom licu, što igrača tjera da okreće kocku.

## Žuti bridovi (Dvije kocke; postavka, zadano uključeno)

Od razine 11 neki su vanjski bridovi žuti (1–2 na početku, do 8 na kraju). Žuti
brid nije izlaz: strelica prelazi preko njega na susjednu stranu i ide dalje do
prvog običnog brida. Generator cilja dio strelica koje izlaze preko žutog brida
(`over`) i onih koje su blokirane tek iza njega, pa izgledaju slobodno (`traps`).

## Posebne strelice (postavka, zadano uključeno)

- **Led** (cijan, isprekidano): prvi dodir samo razbije led, bez gubitka života.
- **Ključ i lokot** (značke iste boje): strelica s lokotom ne može krenuti dok
  strelica s ključem ne izađe; dodir zaključane ne troši život, nego pokaže ključ.
- **Kamen** (sivi kamen, pojedinačno ili u hrpicama od 2–3 polja): nikad se ne miče
  i blokira put; od oko 1,2 % ploče na prvoj razini do 3,2 % na zadnjoj.

Količina raste s razinom; generator provjerava da je svaka razina rješiva.

## Igrači

Svaki igrač (avatar + ime) ima svoj napredak, zvjezdice, postavke i povijest
odigranih razina (rezultat, vrijeme, izgubljeni životi; zadnjih 300). Pri prvom
pokretanju postoje Ida i Stipica (Stipica preuzima napredak iz starijih verzija);
novi se dodaju na ekranu Igrači. Sve se sprema lokalno na uređaju
(`localStorage`, ključ `strelice.players.v1`). Postavke se mogu mijenjati i
tijekom igre (gumb ⚙).

## Pokretanje lokalno

Treba samo Node.js (nema npm paketa ni build koraka).

```powershell
npm start
```

Otvori http://localhost:5173. Na mobitelu u istoj Wi-Fi mreži: `http://<IP-računala>:5173`.
Service worker je lokalno isključen (da ne kešira tijekom razvoja); dodaj `?sw=1` za test offline/update ponašanja.

```powershell
npm test
```

Provjerava 300 razina (geometrija + solver). Isti test se vrti prije svakog deploya.

## Deployment (GitHub Pages) – jednokratno postavljanje

1. Napravi repozitorij na GitHubu (npr. `strelice`) i pushaj ovaj folder na granu `main`.
2. Na GitHubu: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Svaki push na `main` pokreće `.github/workflows/deploy.yml`: testovi → objava mape `public/`.
4. Igra je na `https://<korisnik>.github.io/strelice/`.

## Instalacija na Android

Otvori adresu u Chromeu → izbornik ⋮ → **Instaliraj aplikaciju** (ili „Dodaj na početni zaslon”).
Igra dobiva ikonu, radi preko cijelog zaslona i **offline**.

## Nadogradnje (upgrade)

```powershell
npm run bump
git commit -am "Opis promjene"
git push
```

`npm run bump` podiže verziju u `public/version.js` (`bump:minor` za veće promjene).
Nakon pusha GitHub Actions objavi novu verziju; instalirana aplikacija je preuzme u
pozadini i pokaže „**Nova verzija je spremna – Osvježi**”. Napredak igrača ostaje sačuvan.

> Važno: verzija se **mora** podići kod svake objave – o njoj ovisi da li uređaji preuzmu novi kod.
> Ako dodaš novu datoteku u `public/`, dodaj je i u popis `ASSETS` u `public/sw.js`.

## APK / Google Play (opcionalno)

PWA se može zapakirati kao Android aplikacija koja i dalje učitava kod s weba, pa
nadogradnje i dalje idu samo kroz `git push`:

- **PWABuilder** (najlakše): https://www.pwabuilder.com → upiši URL igre → *Package for stores → Android* → dobiješ potpisan `.aab`/`.apk`.
- **Bubblewrap CLI** (`npx @bubblewrap/cli init --manifest https://.../manifest.webmanifest`), treba JDK + Android SDK.

Za prikaz bez adresne trake (TWA) datoteka `.well-known/assetlinks.json` mora biti na
korijenu domene – na GitHub Pagesu to znači repo `<korisnik>.github.io` ili vlastitu domenu.

## Arhitektura

Logika igre je potpuno odvojena od prikaza:

```
public/
  js/core/          ← jezgra (bez DOM-a, radi i u Node testovima)
    topology.js     ploča: ravna, dijagonalna, površina kocke i kugle (susjedi, zraka, prijelaz brida/granice)
    generator.js    proceduralni generator + krivulja težine
    engine.js       pravila, detekcija kolizije (zraka + matrica zauzetosti), solver, pomoć
  js/renderers/
    render2d.js     Canvas 2D: zmijske animacije, pinch-zoom, pomicanje
    render3d.js     kocka (ortografska projekcija na Canvasu, bez 3D biblioteke)
    renderTwin.js   dvije kocke (zaklanjanje: što je vidljivo i što se može dodirnuti)
    renderSphere.js kugla (nasljeđuje okretanje, zoom i odabir od kocke)
    common.js       animator (pomak duž polilinije), unos dodirom, boje teme
  js/main.js        izbornik, postavke, napredak (localStorage), service worker
  sw.js             offline cache + nadogradnje
tools/              lokalni server, bump verzije, test razina
```

Novi način igre = nova topologija (npr. heksagonalna mreža, drugi oblik) + po potrebi renderer;
engine, generator i solver se ne mijenjaju.

Razlike u odnosu na prijedlog iz specifikacije: umjesto React/Vite/TypeScript/Three.js
koriste se čisti ES moduli bez build koraka (manje alata, trenutni deploy, ~60 KB ukupno).
Struktura je spremna za prelazak na TypeScript/Vite ako projekt naraste.

Parametri težine su u `TIER_PARAMS` u `public/js/core/generator.js`.
