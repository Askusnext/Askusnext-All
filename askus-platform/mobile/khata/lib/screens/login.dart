import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import '../api.dart';
import '../models.dart';
import '../ui.dart';
import '../words.dart' show LangPick;

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});
  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final mobile = TextEditingController(), code = TextEditingController();
  int wait = 0;
  Timer? timer;
  bool sent = false, busy = false, whatsapp = false, test = false;
  String? error;

  @override
  void initState() {
    super.initState();
    ref.read(apiProvider).call<Json>('GET', '/auth/options').then((o) {
      if (mounted) setState(() { whatsapp = o['whatsapp'] == true; test = o['testCode'] == true; });
    }, onError: (_) {});
  }

  @override
  void dispose() {
    timer?.cancel();
    mobile.dispose();
    code.dispose();
    super.dispose();
  }

  Future<void> run(Future<void> Function(Api) f) async {
    if (busy) return;
    setState(() { busy = true; error = null; });
    try {
      await f(ref.read(apiProvider));
    } on ApiError catch (e) {
      error = e.message;
    }
    if (mounted) setState(() => busy = false);
  }

  Future<void> send(String channel) => run((api) async {
    await api.call<Json>('POST', '/auth/request-otp', {'mobile': mobile.text, 'channel': channel});
    sent = true;
    code.clear();
    // The server sends one code every 30 seconds.
    wait = 30;
    timer?.cancel();
    timer = Timer.periodic(const Duration(seconds: 1), (t) { if (!mounted || --wait <= 0) t.cancel(); if (mounted) setState(() {}); });
  });
  Future<void> verify() => run((api) async => api.signIn(await api.call<Json>('POST', '/auth/verify-otp', {'mobile': mobile.text, 'code': code.text})));

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: petrolDeep,
    body: SafeArea(
      bottom: false,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        const Padding(padding: EdgeInsets.fromLTRB(24, 8, 12, 0), child: Align(alignment: Alignment.centerRight, child: LangPick(phoneStore, color: Colors.white))),
        const Padding(padding: EdgeInsets.fromLTRB(24, 4, 24, 28), child: Typed('Askus Khata', style: TextStyle(color: Colors.white, fontSize: 34, height: 1, letterSpacing: -1, fontWeight: FontWeight.w800))),
        Expanded(child: Container(
          decoration: const BoxDecoration(color: Colors.white, borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
          child: SingleChildScrollView(padding: const EdgeInsets.all(24), child: AutofillGroup(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(sent ? 'Enter the 6-digit code' : 'Log in with your mobile number', style: const TextStyle(fontSize: 25, height: 1.25, fontWeight: FontWeight.w600)),
            const SizedBox(height: 20),
            if (!sent)
              TextField(key: const Key('mobile'), controller: mobile, keyboardType: TextInputType.phone, autofillHints: const [AutofillHints.telephoneNumberNational], onSubmitted: (_) => send('sms'), style: const TextStyle(fontSize: 22), decoration: InputDecoration(labelText: tr('Mobile number'), prefixText: '+91 ', helperText: tr('New here? We make your account when you log in.')))
            else
              TextField(key: const Key('code'), controller: code, autofocus: true, keyboardType: TextInputType.number, autofillHints: const [AutofillHints.oneTimeCode], inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)], onChanged: (v) { if (v.length == 6) verify(); }, style: const TextStyle(fontSize: 26, letterSpacing: 8, fontWeight: FontWeight.w600), decoration: InputDecoration(labelText: tr('Code sent to ${mobile.text}'), helperText: test ? 'This server is in test mode. The code is 123456.' : null)),
            if (error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(error!, style: const TextStyle(color: gaveColor, fontSize: 16))),
            const SizedBox(height: 20),
            FilledButton(onPressed: busy ? null : sent ? verify : () => send('sms'), child: Text(busy ? 'Please wait…' : sent ? 'Log in' : 'Send code')),
            if (!sent && whatsapp) Padding(padding: const EdgeInsets.only(top: 10), child: OutlinedButton(onPressed: busy ? null : () => send('whatsapp'), child: const Text('Send code on WhatsApp'))),
            if (sent) Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
              TextButton(onPressed: () => setState(() { sent = false; error = null; }), child: const Text('Change number')),
              TextButton(onPressed: busy || wait > 0 ? null : () => send('sms'), child: Text(wait > 0 ? 'New code in $wait s' : 'Send a new code')),
            ]),
          ]))),
        )),
      ]),
    ),
  );
}
