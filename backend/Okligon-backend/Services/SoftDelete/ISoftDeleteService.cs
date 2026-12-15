using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Okligon_backend.DTOs.SoftDelete;

namespace Okligon_backend.Services.SoftDelete
{
    public interface ISoftDeleteService
    {
        Task<bool> SoftDeleteAsync(SoftDeleteRequestDto dto);
        Task<bool> RestoreAsync(RestoreRequestDto dto);
        Task<IEnumerable<DeletedItemDto>> GetDeletedItemsAsync(Guid userId);
        Task<int> HardDeleteExpiredItemsAsync(); 
    }
}