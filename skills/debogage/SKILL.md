---
name: debogage
description: Méthode pour corriger un bug ou une erreur (message d'erreur, programme qui plante, résultat faux).
---
1. Reproduis : lance la commande qui échoue et lis le message d'erreur EN ENTIER (fichier, ligne, type d'erreur).
2. Localise : read_file autour de la ligne indiquée ; grep le nom de la fonction ou de la variable en cause pour voir où elle est utilisée.
3. Formule UNE hypothèse sur la cause, en une phrase. Si tu n'es pas sûr, ajoute un print/console.log ciblé et relance pour la confirmer.
4. Corrige la cause, pas le symptôme : un seul changement à la fois avec edit_file.
5. Relance exactement la même commande qu'à l'étape 1 et vérifie que l'erreur a disparu, puis lance les tests s'il y en a.
6. Si ça échoue encore après 3 essais : arrête, résume ce que tu as essayé et ce que tu as observé, et demande une piste à l'utilisateur.
7. Quand c'est réglé, si la cause pouvait se reproduire ailleurs, appelle retenir avec la leçon.
