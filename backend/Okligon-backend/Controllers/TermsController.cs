using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Okligon_backend.Services.Auth;

namespace Okligon_backend.Controllers
{
    [ApiController]
    [Route("api/terms")]
    public class TermsController : ControllerBase
    {
        // GET /api/terms -> az elfogadandó ÁSZF verziója és hatálybalépése
        [AllowAnonymous]
        [HttpGet]
        [ProducesResponseType(StatusCodes.Status200OK)]
        public IActionResult GetCurrent() =>
            Ok(new { version = TermsOfService.CurrentVersion, effectiveDate = TermsOfService.EffectiveDate });
    }
}
