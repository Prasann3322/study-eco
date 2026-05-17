# Security Specification - StudyStream

## Data Invariants
1. A message must have a valid senderId matching the authenticated user.
2. A message must belong to an existing channel (implicitly checked via path).
3. Timestamps must be server-generated.
4. Users can only edit their own profiles.
5. Daily stats must be tied to the authenticated user.
6. Only admins can create announcements.

## The "Dirty Dozen" Payloads (Messages)
1. **Identity Spoofing**: `{"content": "hi", "senderId": "other_user_id", "type": "text", "createdAt": serverTimestamp()}` -> DENIED
2. **Ghost Keys**: `{"content": "hi", "senderId": "my_id", "type": "text", "createdAt": serverTimestamp(), "isAdmin": true}` -> DENIED
3. **Type Poisoning**: `{"content": "hi", "senderId": "my_id", "type": "malicious_type", "createdAt": serverTimestamp()}` -> DENIED
4. **Timestamp Spoofing**: `{"content": "hi", "senderId": "my_id", "type": "text", "createdAt": "2020-01-01T00:00:00Z"}` -> DENIED
5. **Large Content Attack**: `{"content": "A".repeat(10000), ...}` -> DENIED
6. **Invalid ID injection**: Document ID with 2KB junk -> DENIED
7. **Unverified Write**: Writing when `email_verified` is `false` -> DENIED (per policy)
8. **PII Leak**: Reading someone else's private User fields -> DENIED
9. **Relational Break**: Creating a message with a non-existent `replyTo.id` -> DENIED
10. **State Corruption**: Updating a message's `senderId` after creation -> DENIED
11. **Reaction Spam**: Adding 1000 reactions -> DENIED
12. **Admin Bypass**: Non-admin trying to set `isAdmin` in User profile -> DENIED

## Red Team Evaluation
| Collection | Identity Spoofing | State Shortcutting | Resource Poisoning |
|------------|-------------------|--------------------|--------------------|
| Users      | Blocked (isOwner) | Blocked (isValid)  | Blocked (String size) |
| Channels   | Blocked (isSignedIn)| N/A              | Blocked (String size) |
| Messages   | Blocked (isValid) | Blocked (Immutable)| Blocked (String size) |
| Stats      | Blocked (isOwner) | N/A                | Blocked (isValid)  |
