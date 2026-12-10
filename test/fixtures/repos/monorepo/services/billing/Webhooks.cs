public class Webhooks {
  public void Handle(string json, string sig, string secret) {
    var evt = EventUtility.ConstructEvent(json, sig, secret);
  }
}
