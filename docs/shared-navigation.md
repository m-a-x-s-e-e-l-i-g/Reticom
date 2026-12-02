# Gedeelde navigatie

## Gebruik

1. Tik in Field of op de teamkaart van Command op een operator. Kies **Direct Line**, **Walking Route** of **Driving Route**. In Field kun je dezelfde routekeuzes gebruiken voor waypoints.
2. Bij de start deelt Reticom de bestemming automatisch met het team. Zodra een berekende route beschikbaar is, kan het gedeelde plan ook het traject tonen.
3. **Ops → Shared routes** toont de plannen. Tik op een route om deze op de kaart te bekijken, inclusief de richtingen. **FOLLOW & SHARE** volgt dezelfde geometrie en maakt jouw navigatie zichtbaar voor het team.
4. Command toont gedeelde routes op de kaart en in het Ops-paneel. Je kunt op de stippellijn of de bestemming tikken om het plan te openen. All Teams houdt routes gescheiden per team.

## Een operator op de kaart volgen

Open de operator op de kaart en kies **Follow**. De kaart centreert op nieuwe positiemeldingen van die operator. Sleep de kaart of kies **Pause follow** om het volgen te pauzeren. Sluit de operator-popup om te stoppen. De popup toont ook hoe lang geleden de positie is bijgewerkt. Deze knop bedient alleen de kaartcamera.

<img src="screenshots/field-operator-navigation.png" width="360" alt="Operator-popup in Field met drie routekeuzes en Follow">

Een volger krijgt wijzigingen van de oorspronkelijke deler. Als die de route beëindigt of vervangt, eindigt het volgen. Tik op **SHARED** in de navigatiebalk om het delen voor de lopende route te stoppen. Het kruisje beëindigt de navigatie en stopt het delen. Een gesloten of gesuspendeerde WebView verwijdert een gedeeld plan niet: open het in Ops om te hervatten of het delen te stoppen.

Routes zijn gestippelde plannen met eigenaar, bestemming en tijdstip. De GPS-positie en bewegingstrace zijn afzonderlijke gegevens. De app claimt geen live voortgang of gesproken turn-by-turn navigatie wanneer alleen een route beschikbaar is.

## Netwerk en privacy

- Nieuwe navigatie wordt standaard gedeeld met je huidige team. Bij het volgen deelt Reticom het gekozen traject.
- `navigation.updated` en `navigation.stopped` zijn ondertekende, teamgebonden events over geauthenticeerde, versleutelde Reticulum Links. De afzender komt uit de geverifieerde envelope, nooit uit een requestveld.
- Eén huidig plan per afzender. Revisions zijn oplopende, persistente tellers, onafhankelijk van telefoonklokken. Een stop blijft als tombstone bewaard zodat oude events of oudere snapshots de route niet herstellen.
- De bestaande duurzame Field-outbox bundelt opeenvolgende updates tot de nieuwste gewenste toestand. **Queued** betekent nog niet afgeleverd. Mission sync bewaart de nieuwste navigatiestatus buiten de beperkte chatgeschiedenis.
- Een community transportnode vervangt de teamhost niet. Delen volgt de bestaande teamhost/handover/synchronisatiepaden.
- Online routeberekening stuurt begin- en eindcoördinaten naar de routingdienst. Een gedeeld traject openen of volgen gebruikt de beschikbare geometrie. Met een geïnstalleerd [offline routepakket](offline-navigation.md) kun je ook nieuwe wandel- en autoroutes lokaal berekenen.

## Ontwikkeling

`GET /api/navigation` retourneert `{plans, sender_hash}`. Plannen bevatten `active`, `route_id`, `revision`, `callsign`, `network` en voor actieve plannen uitgepakte `[longitude, latitude]`-coördinaten.

`PUT /api/navigation` accepteert `label`, `mode` (`direct`/`route`), `origin`, `target`, `target_kind`, `target_id`, `coordinates`, `distance_m`, `duration_s`, optionele `following: {sender_hash, route_id}` en `directions: [{text, distance_m}]`. Route-ID/revision worden door de lokale server bepaald. `DELETE /api/navigation` stopt uitsluitend het eigen plan.

Geometrie wordt op vijf decimalen gecodeerd als polyline, zonder punten weg te laten. Grenzen: 4.000 punten, 12 KB voor het event en maximaal 64 richtingen / 4 KB. Een te grote route wordt expliciet geweigerd, niet stilzwijgend vereenvoudigd. API-writes worden geserialiseerd zodat een vertraagde update niet achter een stop terechtkomt; de UI houdt ook rekening met een gewijzigde deelkeuze tijdens lopende requests.

Gerichte tests:

```powershell
.\.venv\Scripts\python.exe -m pytest tests/test_navigation.py
node --test tests/shared-navigation-model.test.mjs tests/shared-navigation-ui.test.mjs
$env:RETICOM_NETWORK_TESTS = '1'
.\.venv\Scripts\python.exe -m pytest -s tests/test_navigation_network.py
```

De netwerktest gebruikt geïsoleerde echte Reticulum-processen: 1.000 routepunten plus richtingen, een late deelnemer na 110 nieuwere berichten, afzenderisolatie, herstart met wachtrij en aflevering van een stop nadat de host terugkomt. Testdata raakt geen gebruikersteam of communitynode.
