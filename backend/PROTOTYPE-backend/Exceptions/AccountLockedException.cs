namespace PROTOTYPE_backend.Exceptions;

/// <summary>
/// Túl sok sikertelen bejelentkezés után a fiók ideiglenesen zárolva van.
/// Az errorMessages.json 429-es státuszra és FIOK_ZAROLVA kódra képezi le.
/// </summary>
public class AccountLockedException : Exception
{
    public AccountLockedException(string message) : base(message) { }
}
