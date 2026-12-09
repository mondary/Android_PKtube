# Kit média — PKTube

## Sources

- Captures : émulateur Android (`pktube-test`, 1080×2400), application `2026.12.44`, contenu réel (recherche « Big Buck Bunny », favoris CinePulse / Coflix / FS3). Le favori de test et la bibliothèque de test ont été supprimés avant la capture 02.
- Recadrage 02 : barre d’adresse retirée (`about:blank`), puis bas de page vide coupé à 1700 px.
- Polices : Instrument Serif (OFL) et Inter (OFL), téléchargées depuis google/fonts ; woff2 pour le web, TTF pour ImageMagick.
- GSAP 3.12.5 et ScrollTrigger, copiés depuis jsDelivr dans `assets/vendor/`.

## Commandes

```sh
# captures (émulateur)
adb -s emulator-5564 exec-out screencap -p > store/screenshots/01-youtube.png

# versions web
magick store/screenshots/01-youtube.png -resize 900x -quality 82 store/assets/shots/01-youtube.webp

# bannière et carte
magick ... store/assets/banner-1544x500.png
magick ... store/assets/card-1200x630.png

# tour (GIF + MP4) depuis les trois états
ffmpeg -loop 1 -framerate 12 -t 2.4 -i tour/1.png ... \
  -filter_complex "[a][b]xfade=transition=fade:duration=0.6:offset=1.8[ab];[ab][c]xfade=...:offset=3.6[out]" \
  -map "[out]" -r 12 -pix_fmt yuv420p store/videos/pktube-tour.mp4
ffmpeg -i store/videos/pktube-tour.mp4 -vf "fps=12,split[a][b];[a]palettegen[p];[b][p]paletteuse" store/gifs/pktube-tour.gif
```

## Limites

- Le GIF et le MP4 sont un tour de trois états réels en fondu, pas une capture d’interaction au doigt.
- Aucune capture Android Auto (indisponible sur l’émulateur) : la section voiture est un panneau illustratif.
- Les captures sont en anglais (émulateur), la page est bilingue FR/EN.
- Les tailles et le rendu ont été vérifiés par captures Chrome headless à 500 et 1440 px, en FR, EN et sans JavaScript.
