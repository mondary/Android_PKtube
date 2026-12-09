import { useState } from 'react'
import { Pressable, View } from 'react-native'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import i18next from 'i18next'
import { clsx } from '@/lib/utils'
import { NouText } from '../NouText'
import { NouLink } from '../link/NouLink'

const surface = 'overflow-hidden rounded-[24px] bg-white dark:bg-zinc-900'

// PKTube's own FAQ, in both languages: the upstream NouTube FAQ answered
// questions this app does not even have.
const FAQ = [
  {
    q: { fr: 'Comment mettre à jour PKTube ?', en: 'How do I update PKTube?' },
    a: {
      fr: 'Réglages → « Vérifier la mise à jour », juste sous « À propos ». La version se télécharge depuis GitHub Releases et Android demande une confirmation avant d’installer. Aucune réinstallation n’est nécessaire.',
      en: 'Settings → “Check for updates”, right under “About”. The new version downloads from GitHub Releases and Android asks for confirmation before installing. No reinstall needed.',
    },
  },
  {
    q: { fr: 'Où sont passées les extensions ?', en: 'Where are the extensions?' },
    a: {
      fr: 'Réglages → Outils → Extensions : y activer, désactiver et en ajouter. uBlock Origin et SponsorBlock s’installent au premier usage du navigateur intégré.',
      en: 'Settings → Tools → Extensions: enable, disable and add them there. uBlock Origin and SponsorBlock install on first use of the built-in browser.',
    },
  },
  {
    q: { fr: 'À quoi sert le bouton flottant ?', en: 'What is the floating button for?' },
    a: {
      fr: 'Il ouvre la liste des services (YouTube, Music, PK Vidéocaster, vos réseaux) et les Paramètres. Il se déplace par glisser et garde sa position. X, Instagram et Facebook se masquent dans Réglages → Préférences → Services.',
      en: 'It opens the list of services (YouTube, Music, PK Vidéocaster, your networks) and Settings. Drag it anywhere, it keeps its spot. X, Instagram and Facebook can be hidden in Settings → Preferences → Services.',
    },
  },
  {
    q: { fr: 'Comment changer de service sans le bouton ?', en: 'How do I switch services without the button?' },
    a: {
      fr: 'Sur l’accueil de PK Vidéocaster, glissez la barre de titre vers la gauche (service suivant) ou la droite (service précédent).',
      en: 'On the PK Vidéocaster home, swipe the title bar left (next service) or right (previous service).',
    },
  },
  {
    q: { fr: 'Le retour quitte Vidéocaster ?', en: 'Does Back leave Vidéocaster?' },
    a: {
      fr: 'Non. Le retour reste dans le navigateur et rejoint son accueil au début de l’historique. Il n’y a pas de croix : c’est le bouton flottant qui change de service.',
      en: 'No. Back stays in the browser and returns to its home at the start of the history. There is no close button: the floating button switches services.',
    },
  },
  {
    q: { fr: 'Mes onglets et les réseaux se mélangent-ils ?', en: 'Do my tabs and the social networks mix?' },
    a: {
      fr: 'Non. Les réseaux ouverts par le bouton flottant vivent en dehors des onglets de Vidéocaster ; une adresse de réseau ouverte à la main reste un onglet normal. Les onglets sont conservés d’une session à l’autre.',
      en: 'No. Networks opened from the floating button live outside Vidéocaster tabs; a network address opened manually stays a normal tab. Tabs survive between sessions.',
    },
  },
  {
    q: { fr: 'À quoi sert la petite bulle en bas à gauche ?', en: 'What is the small bubble on the bottom left?' },
    a: {
      fr: 'Une vidéo ou un son joue dans un onglet du navigateur, même en arrière-plan : la pastille garde la source accessible. Ses boutons mettent en pause ou reprennent la lecture, et reviennent à la vidéo.',
      en: 'A video or sound plays in a browser tab, even in the background: the pill keeps the source available. Its buttons pause or resume playback and return to the video.',
    },
  },
  {
    q: { fr: 'Pourquoi « Flux 1, 2, 3 » et où sont les autres serveurs ?', en: 'Why “Stream 1, 2, 3” and where are the other servers?' },
    a: {
      fr: 'Chaque flux porte le nom du serveur et la qualité (ex. « cdn.site · 1080p »), un seul flux par serveur. Un serveur d’un site de streaming ne charge son flux qu’au clic : il n’apparaît dans la liste qu’après avoir été ouvert.',
      en: 'Each stream is named by server and quality (e.g. “cdn.site · 1080p”), one stream per server. A streaming site’s server only loads its stream when clicked: it appears in the list after you open it.',
    },
  },
  {
    q: { fr: 'Comment télécharger une vidéo ?', en: 'How do I download a video?' },
    a: {
      fr: 'Sur une page YouTube, le bouton de téléchargement de la barre. Dans Vidéocaster, l’icône lecture ouvre la feuille des flux (lecture, cast) et un appui long sur une image la télécharge ou copie son adresse.',
      en: 'On a YouTube page, use the download button in the toolbar. In Vidéocaster, the play icon opens the stream sheet (play, cast) and long-pressing an image downloads it or copies its address.',
    },
  },
  {
    q: { fr: 'D’où viennent les vignettes de l’accueil ?', en: 'Where do the home tiles come from?' },
    a: {
      fr: 'Après la première ouverture d’un site, PKTube garde une capture locale de la page sur l’appareil. Rien n’est envoyé à un service externe.',
      en: 'After a site is opened once, PKTube keeps a local screenshot of the page on the device. Nothing is sent to any external service.',
    },
  },
  {
    q: { fr: 'Où est l’historique local ?', en: 'Where is the local history?' },
    a: {
      fr: 'Réglages → section YouTube → Historique local : les vidéos regardées sur cet appareil.',
      en: 'Settings → YouTube section → Local history: videos watched on this device.',
    },
  },
  {
    q: { fr: 'La connexion Google échoue dans le navigateur intégré ?', en: 'Google sign-in fails in the embedded browser?' },
    a: {
      fr: 'Réessayez, puis passez par « Ouvrir dans le navigateur système » (menu Extensions) pour continuer dans une session séparée. Le remplissage automatique Android est pris en charge.',
      en: 'Try again, then use “Open in system browser” (Extensions menu) to continue in a separate session. Android autofill is supported.',
    },
  },
]

/** The in-app PKTube FAQ, replacing the upstream NouTube one. */
export const FaqContent = () => {
  const language = (i18next.language || 'fr').startsWith('en') ? 'en' : 'fr'
  const [open, setOpen] = useState<number | null>(0)
  return (
    <View className="gap-4">
      {FAQ.map((item, index) => (
        <View key={item.q.fr} className={surface}>
          <Pressable
            onPress={() => setOpen(open === index ? null : index)}
            className="flex-row items-center gap-3 px-4 py-4 active:bg-zinc-200/80 dark:active:bg-zinc-800/80"
            accessibilityRole="button"
            accessibilityState={{ expanded: open === index }}
            accessibilityLabel={item.q[language]}
          >
            <NouText className="flex-1 font-medium leading-5">{item.q[language]}</NouText>
            <MaterialIcons name={open === index ? 'expand-less' : 'expand-more'} size={20} color="#71717a" />
          </Pressable>
          {open === index ? (
            <View className={clsx('border-t-2 border-zinc-100 dark:border-zinc-950 px-4 pb-4 pt-3')}>
              <NouText className="text-sm leading-5 text-zinc-600 dark:text-zinc-400">{item.a[language]}</NouText>
            </View>
          ) : null}
        </View>
      ))}
      <View className={surface}>
        <NouLink href="https://github.com/mondary/Android_PKtube">
          <View className="px-4 py-4">
            <NouText className="font-medium">GitHub</NouText>
            <NouText className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400">
              {language === 'en'
                ? 'A question without an answer? Open an issue on the PKTube repository.'
                : 'Une question sans réponse ? Ouvrez une issue sur le dépôt PKTube.'}
            </NouText>
          </View>
        </NouLink>
      </View>
    </View>
  )
}
