using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;

namespace PROTOTYPE_backend.DTOs.Admin;

#region Request DTOs

public record AdminCreateRoleDto(
    [Required] string Name,
    List<string> Permissions
);

public record UpdateRolePermissionsDto(
    [Required] List<string> Permissions
);

public record UpdateUserGlobalRoleDto(
    [Required] sbyte NewGlobalRole
);

#endregion

#region Response DTOs

public record UserAdminViewDto(
    Guid Id,
    string Name,
    string Email,
    sbyte GlobalRole,
    bool Is2FaEnabled,
    DateTime CreatedAt,
    DateTime? DeletedAt,
    string? AvatarUrl = null,
    bool IsActive = true,
    sbyte TwoFactorType = 0,
    DateTime? UpdatedAt = null,
    string? Bio = null
);

public record SystemOverviewStatsDto(
    int TotalUsers,
    int ActiveUsers,
    int TotalWorkspaces,
    int TotalProjects,
    int TotalTasks,
    int SuspendedUsers = 0,
    int SystemAdmins = 0,
    int NewUsersLast7Days = 0,
    int NewUsersLast30Days = 0,
    int ActiveSessions = 0,
    int TotalChatMessages = 0,
    int TotalFiles = 0,
    long TotalStorageBytes = 0,
    List<TaskStatusCountDto>? TasksByStatus = null,
    List<ProjectStatusCountDto>? ProjectsByStatus = null
);

public record TaskStatusCountDto(sbyte Status, int Count);

public record ProjectStatusCountDto(sbyte Status, int Count);

public record AdminSessionDto(
    Guid SessionId,
    Guid UserId,
    string UserName,
    string UserEmail,
    string? DeviceInfo,
    string? IpAddress,
    bool IsRevoked,
    bool IsExpired,
    bool IsCurrent,
    DateTime ExpiresAt,
    DateTime? CreatedAt,
    DateTime? UpdatedAt
);

public record AdminSessionPageDto(
    List<AdminSessionDto> Items,
    int TotalCount,
    int Page,
    int PageSize
);

public record LogEntryDto(
    DateTime? Timestamp,
    string Level,
    string Category,
    string Message
);

public record LogFileDto(
    string Name,
    long SizeBytes,
    DateTime LastWriteUtc
);

public record LogViewDto(
    string File,
    List<LogFileDto> Files,
    int TotalEntries,
    int MatchedEntries,
    bool Truncated,
    List<LogEntryDto> Entries
);

public record UserRoleResponseDto(
    Guid RoleId,
    string RoleName,
    List<string> Permissions,
    bool IsDefault = true,
    bool IsReadOnly = false,
    Guid? WorkspaceId = null
);

#endregion