# Kit média — PKTube

## Sources

- Captures : émulateur Android (`pktube-test`, 1080×2400), application `2026.12.181` (YouTube avec Big Buck Bunny, YouTube Cast vers PKTube TV, lecteur Android avec geste de vitesse). Captures 02 et 03 : page de démonstration CINE servie en local, Big Buck Bunny (Blender Foundation, CC BY).
- TV : émulateur Android TV 1280×720, application `PKTube TV 2026.12.175`.
- Vignettes des cartes : images WebP 900 px de large, générées depuis `store/screenshots/`.
- Polices : Instrument Serif (OFL) et Inter (OFL), téléchargées depuis google/fonts ; woff2 pour le web, TTF pour ImageMagick.
- GSAP 3.12.5 et ScrollTrigger, copiés depuis jsDelivr dans `assets/vendor/`.

## Commandes

```sh
# captures (émulateur Android, 1080×2400)
adb -s emulator-5554 exec-out screencap -p > store/screenshots/01-youtube.png
adb -s emulator-5554 exec-out screencap -p > store/screenshots/02-videocaster.png
adb -s emulator-5554 exec-out screencap -p > store/screenshots/03-now-playing.png
adb -s emulator-5554 exec-out screencap -p > store/screenshots/04-cast-remote.png
adb -s emulator-5554 exec-out screencap -p > store/screenshots/05-player-gestures.png
adb -s emulator-5562 exec-out screencap -p > store/screenshots/06-pktube-tv.png

# versions web
magick store/screenshots/01-youtube.png -resize 900x -quality 82 store/assets/shots/01-youtube.webp
magick store/screenshots/02-videocaster.png -resize 900x -quality 82 store/assets/shots/02-videocaster.webp
magick store/screenshots/03-now-playing.png -resize 900x -quality 82 store/assets/shots/03-now-playing.webp

# tour (GIF + MP4) depuis les trois captures
ffmpeg -loop 1 -framerate 12 -t 2.4 -i tour/1.png -loop 1 -framerate 12 -t 2.4 -i tour/2.png -loop 1 -framerate 12 -t 2.4 -i tour/3.png \
  -filter_complex "[0][1]xfade=transition=fade:duration=0.6:offset=1.8[ab];[ab][2]xfade=transition=fade:duration=0.6:offset=3.6[out]" \
  -map "[out]" -r 12 -pix_fmt yuv420p store/videos/pktube-tour.mp4
ffmpeg -i store/videos/pktube-tour.mp4 -vf "fps=12,split[a][b];[a]palettegen[p];[b][p]paletteuse" store/gifs/pktube-tour.gif
ffmpeg -i store/videos/pktube-tour.mp4 -vf "fps=12,scale=270:600:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse" store/gifs/pktube-tour-compact.gif
```

## Limites

- Le GIF et le MP4 sont un tour de trois captures en fondu, pas une capture d’interaction au doigt.
- Aucune capture Android Auto (indisponible sur l’émulateur) : la section voiture est un panneau illustratif.
- Les captures sont en anglais (émulateur), la page est bilingue FR/EN.
- Les tailles et le rendu ont été vérifiés par captures Chrome headless à 500 et 1440 px, en FR, EN et sans JavaScript.
