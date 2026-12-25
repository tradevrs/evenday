# Put Evenday on your phone

There is no login. One private link opens the figures, on any device. Without the link, the page shows nothing.

**Never put in these files:** real figures, statements, backups, a service account key, or your private link.

## In Firebase ([console.firebase.google.com](https://console.firebase.google.com))

1. **Create a project** on the free Spark plan. Google Analytics isn't needed.
2. **Get the web config.** Choose the web icon `</>`, give the app a nickname, and paste `apiKey`, `authDomain`, `projectId` and `appId` into `config.js`.
3. **Create the database.** Go to **Firestore Database > Create database**, choose a location near you, and start in **production mode**.

## Make the private link

4. In a folder outside this one, run this. It prints a new code and its fingerprint:

   ```
   node -e "const c=require('crypto'),k=c.randomBytes(32).toString('base64url');console.log(k,c.createHash('sha256').update(k).digest('hex'))"
   ```

5. In `firestore.rules`, replace `PASTE_FINGERPRINT` with the fingerprint, and publish that under **Firestore Database > Rules**. Don't save the real fingerprint in this folder.
6. Your private link is the page address followed by `#k=` and the code.

## Publish and open

7. Put the contents of this folder in a GitHub repository. Go to **Settings > Pages**, choose **Deploy from a branch**, and pick `main` and `/ (root)`.
8. Open the private link once on each device. Then add it to the home screen: Safari, Share, **Add to Home Screen**, or Chrome, menu, **Add to Home screen**. If the icon asks for the link, paste it once.

## Good to know

- **Anyone with the link can see, change and erase everything.** Share it only with people you trust.
- **If the link gets out:** download a backup, repeat steps 4 to 6, open the new link and restore the backup. The old link stops working once the rules are published.
- **Offline:** each device that opened the link keeps a copy.
- **Backups:** the free plan has no automatic ones. Use **Settings > Download backup** now and then.
- **Privacy:** Google stores the data, and it isn't end-to-end encrypted.
