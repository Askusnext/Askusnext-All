# Askus Khata, phone app

The same khata as the website, on the same server. How everything fits together is in [docs/askus-khata.md](../../docs/askus-khata.md).

```
flutter run --dart-define=API_URL=http://10.0.2.2:4000/api/khata
flutter test test/widget_test.dart
```

The tests in `test/live` drive the real screens against a running server; how to start each one is written at its top.

For a release, `API_URL` must be the https address of the server ending in `/api/khata`, and `android/key.properties` must name your own signing key. Neither the key nor that file belongs in git.
