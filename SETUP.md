# Put Evenday on your phone

About 20 minutes, once, best done on a computer. Until step 7 the app keeps working in this browser only.
Button names in Firebase and GitHub may differ slightly from these.

**Never put in these files:** real figures, statements, backups, or a service account key.

## In Firebase ([console.firebase.google.com](https://console.firebase.google.com))

1. **Create a project.** Choose **Create a project** and name it, for example, `evenday`. Use a new one, separate from your older projects. Google Analytics isn't needed. Stay on the free Spark plan.
2. **Get the web config.** On the project page choose the web icon `</>`, give the app a nickname, and leave Firebase Hosting unticked. Copy the `firebaseConfig` values and keep them for step 7.
3. **Switch on Google sign-in.** Go to **Authentication > Get started > Sign-in method > Google**, turn it on, pick your support email, and save.
4. **Allow your web address.** Go to **Authentication > Settings > Authorized domains > Add domain** and enter `YOUR-GITHUB-NAME.github.io`, without `https://` and without a path. If you use your own domain, add that instead.
5. **Create the database.** Go to **Firestore Database > Create database**. Choose a location near you, since it can't be changed later, and start in **production mode**.
6. **Lock it to your account.** Go to **Firestore Database > Rules**, replace everything with the contents of `firestore.rules`, and publish. Nobody can get in yet, and that's correct. You'll add your user ID in step 9.

## In the app's files

7. **Paste the config.** In `config.js`, replace `null` with the values from step 2:

   ```js
   window.EVENDAY_FIREBASE = {
     apiKey: '...',
     authDomain: '...',
     projectId: '...',
     appId: '...'
   };
   ```

8. **Publish.** Put the contents of this `evenday` folder, and nothing from the folders around it, in a GitHub repository. Then go to **Settings > Pages**, choose **Deploy from a branch**, and pick `main` and `/ (root)`. Anyone can open the page, but it holds no figures.

## On your phone

9. **Sign in once.** Open the page and choose **Sign in with Google**. It will say the account can't open the figures yet and show your user ID. Copy it, put it in the rules in place of `PASTE_YOUR_USER_ID`, publish the rules, and choose **Try again**.
10. **Add it to your home screen.** On iPhone: Safari, Share, **Add to Home Screen**. On Android: Chrome, menu, **Add to Home screen**.

## Check the lock

- Sign in with a different Google account. It must say the account can't open the figures.
- In Firebase, **Rules > Rules Playground**: a read of `/users/anyone/settings/main` without signing in must be denied.

## Good to know

- **iPhone:** Google sign-in from a home-screen icon is the part most likely to misbehave. If it does, use the page in Safari and tell me what you see.
- **Offline:** tick "This is my own device" when signing in to keep a copy on that device. Leave it unticked on shared ones.
- **Backups:** the free plan has no automatic ones. Use **Settings > Download backup** now and then.
- **Privacy:** Google stores the data, and it isn't end-to-end encrypted. Use nicknames for debts.
