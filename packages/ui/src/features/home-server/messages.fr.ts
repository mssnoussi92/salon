// The home server's words in French (AND-03; 05 §4.12.5, §7.6). In the Android app's catalogue alone.
import type { homeServerEn } from './messages.en.ts';

export const homeServerFr = {
  'server.title': 'Serveur de la maison',
  'server.hint':
    'Cherche dans tout ce que contiennent vos comptes, et envoie des comptes d’un appareil à l’autre.',
  'server.none': 'Aucun',
  'server.lead':
    'Le serveur de Salon à la maison permet deux choses\u202f: chercher dans tout ce que contiennent vos comptes, et envoyer des comptes d’un appareil à l’autre. Salon fonctionne aussi sans lui.',

  'server.address': 'Adresse du serveur de la maison',
  'server.address.hint':
    'Celle qui ouvre Salon dans un navigateur à la maison. Salon ajoute http tout seul.',
  'server.use': 'Utiliser ce serveur',
  'server.remove': 'N’utiliser aucun serveur',
  'server.empty': 'Saisissez d’abord l’adresse',
  'server.asking': 'Connexion au serveur…',
  'server.kept': 'Le serveur de Salon a répondu. Salon redémarre avec lui…',
  'server.removed': 'Salon redémarre sans serveur…',

  'server.wrong.address':
    'Salon ne peut pas utiliser cette adresse. Saisissez seulement son nom ou ses chiffres, et son port s’il y en a un.',
  'server.wrong.salon':
    'Quelque chose répond à cette adresse, mais pas le serveur de Salon. Vérifiez le port, ou réessayez plus tard.',
  'server.wrong.unreachable':
    'Rien ne répond à cette adresse. Vérifiez-la, et vérifiez que cet appareil est sur le réseau de la maison.',
  'server.wrong.offline': 'Cet appareil n’a pas de réseau. Vérifiez son Wi-Fi, puis réessayez.',
  'server.wrong.kept': 'Cet appareil n’a pas pu garder ce changement. Réessayez.',

  'server.search':
    'Avec un serveur de la maison, la recherche porte sur tout ce que contiennent vos comptes.',
  'server.type': 'Saisir l’adresse du serveur',
} satisfies typeof homeServerEn;
