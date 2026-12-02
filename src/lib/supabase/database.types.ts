
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "activity_read": {
                  Row: {
                    "message_id": string,"read_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "message_id": string,"read_at"?: string,"user_id": string
                  }
                  Update: {
                    "message_id"?: string,"read_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "activity_read_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "message"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "activity_read_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"attachment": {
                  Row: {
                    "channel_id": string,"content_type": string | null,"created_at": string,"declared_type": string | null,"id": string,"kind": string | null,"message_id": string | null,"name": string,"position": number | null,"size_bytes": number,"status": string,"storage_path": string,"uploader_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel_id": string,"content_type"?: string | null,"created_at"?: string,"declared_type"?: string | null,"id"?: string,"kind"?: string | null,"message_id"?: string | null,"name": string,"position"?: number | null,"size_bytes": number,"status"?: string,"storage_path": string,"uploader_id": string,"workspace_id": string
                  }
                  Update: {
                    "channel_id"?: string,"content_type"?: string | null,"created_at"?: string,"declared_type"?: string | null,"id"?: string,"kind"?: string | null,"message_id"?: string | null,"name"?: string,"position"?: number | null,"size_bytes"?: number,"status"?: string,"storage_path"?: string,"uploader_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "attachment_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attachment_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "message"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attachment_uploader_id_fkey"
      columns: ["uploader_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attachment_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspace"
      referencedColumns: ["id"]
    }
                  ]
                },"attachment_cleanup": {
                  Row: {
                    "queued_at": string,"storage_path": string
                  }
                  ComputedFields: never
                  Insert: {
                    "queued_at"?: string,"storage_path": string
                  }
                  Update: {
                    "queued_at"?: string,"storage_path"?: string
                  }
                  Relationships: [
                    
                  ]
                },"audit_event": {
                  Row: {
                    "action": string,"actor_id": string | null,"channel_id": string | null,"id": string,"ip": unknown,"metadata": NonNullable<Json>,"occurred_at": string,"outcome": Database["public"]['Enums']["audit_outcome"],"reason": string | null,"request_id": string | null,"target_id": string | null,"target_type": string,"user_agent": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"channel_id"?: string | null,"id"?: string,"ip"?: unknown,"metadata"?: NonNullable<Json>,"occurred_at"?: string,"outcome": Database["public"]['Enums']["audit_outcome"],"reason"?: string | null,"request_id"?: string | null,"target_id"?: string | null,"target_type": string,"user_agent"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"channel_id"?: string | null,"id"?: string,"ip"?: unknown,"metadata"?: NonNullable<Json>,"occurred_at"?: string,"outcome"?: Database["public"]['Enums']["audit_outcome"],"reason"?: string | null,"request_id"?: string | null,"target_id"?: string | null,"target_type"?: string,"user_agent"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"channel": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"dm_key": string | null,"id": string,"kind": Database["public"]['Enums']["channel_kind"],"last_seq": number,"name": string,"topic": string | null,"visibility": Database["public"]['Enums']["channel_visibility"],"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"dm_key"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["channel_kind"],"last_seq"?: number,"name": string,"topic"?: string | null,"visibility": Database["public"]['Enums']["channel_visibility"],"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"dm_key"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["channel_kind"],"last_seq"?: number,"name"?: string,"topic"?: string | null,"visibility"?: Database["public"]['Enums']["channel_visibility"],"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "channel_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "channel_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspace"
      referencedColumns: ["id"]
    }
                  ]
                },"channel_invite_link": {
                  Row: {
                    "channel_id": string,"created_at": string,"created_by": string,"expires_at": string,"id": string,"max_uses": number | null,"revoked_at": string | null,"revoked_by": string | null,"role": Database["public"]['Enums']["workspace_role"],"token_hash": string,"use_count": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel_id": string,"created_at"?: string,"created_by": string,"expires_at": string,"id"?: string,"max_uses"?: number | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"role"?: Database["public"]['Enums']["workspace_role"],"token_hash": string,"use_count"?: number,"workspace_id": string
                  }
                  Update: {
                    "channel_id"?: string,"created_at"?: string,"created_by"?: string,"expires_at"?: string,"id"?: string,"max_uses"?: number | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"role"?: Database["public"]['Enums']["workspace_role"],"token_hash"?: string,"use_count"?: number,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "channel_invite_link_channel_workspace_fkey"
      columns: ["channel_id","workspace_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id","workspace_id"]
    },{
      foreignKeyName: "channel_invite_link_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "channel_invite_link_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "channel_invite_link_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspace"
      referencedColumns: ["id"]
    }
                  ]
                },"channel_member": {
                  Row: {
                    "added_by": string | null,"channel_id": string,"joined_at": string,"last_read_seq": number,"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"channel_id": string,"joined_at"?: string,"last_read_seq"?: number,"user_id": string,"workspace_id": string
                  }
                  Update: {
                    "added_by"?: string | null,"channel_id"?: string,"joined_at"?: string,"last_read_seq"?: number,"user_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "channel_member_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "channel_member_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "channel_member_channel_workspace_fkey"
      columns: ["channel_id","workspace_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id","workspace_id"]
    },{
      foreignKeyName: "channel_member_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"channel_member_dormant": {
                  Row: {
                    "added_by": string | null,"channel_id": string,"joined_at": string,"last_read_seq": number,"set_aside_at": string,"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"channel_id": string,"joined_at": string,"last_read_seq"?: number,"set_aside_at"?: string,"user_id": string,"workspace_id": string
                  }
                  Update: {
                    "added_by"?: string | null,"channel_id"?: string,"joined_at"?: string,"last_read_seq"?: number,"set_aside_at"?: string,"user_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "channel_member_dormant_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "channel_member_dormant_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "channel_member_dormant_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "channel_member_dormant_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspace"
      referencedColumns: ["id"]
    }
                  ]
                },"channel_mute": {
                  Row: {
                    "channel_id": string,"created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel_id": string,"created_at"?: string,"user_id": string
                  }
                  Update: {
                    "channel_id"?: string,"created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "channel_mute_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "channel_mute_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"dnd_schedule": {
                  Row: {
                    "days": (number)[],"enabled": boolean,"end_minute": number,"start_minute": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "days": (number)[],"enabled": boolean,"end_minute": number,"start_minute": number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "days"?: (number)[],"enabled"?: boolean,"end_minute"?: number,"start_minute"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "dnd_schedule_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"do_not_disturb": {
                  Row: {
                    "created_at": string,"until": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"until"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"until"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "do_not_disturb_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"invitation": {
                  Row: {
                    "accepted_at": string | null,"created_at": string,"email": string,"expires_at": string,"id": string,"invite_link_id": string | null,"invited_by": string,"role": Database["public"]['Enums']["workspace_role"],"status": Database["public"]['Enums']["invitation_status"],"token_hash": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"created_at"?: string,"email": string,"expires_at"?: string,"id"?: string,"invite_link_id"?: string | null,"invited_by": string,"role": Database["public"]['Enums']["workspace_role"],"status"?: Database["public"]['Enums']["invitation_status"],"token_hash": string,"workspace_id": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"invite_link_id"?: string | null,"invited_by"?: string,"role"?: Database["public"]['Enums']["workspace_role"],"status"?: Database["public"]['Enums']["invitation_status"],"token_hash"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitation_invite_link_id_fkey"
      columns: ["invite_link_id"]
isOneToOne: false
      referencedRelation: "channel_invite_link"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitation_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitation_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspace"
      referencedColumns: ["id"]
    }
                  ]
                },"invitation_channel": {
                  Row: {
                    "channel_id": string,"invitation_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel_id": string,"invitation_id": string
                  }
                  Update: {
                    "channel_id"?: string,"invitation_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitation_channel_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitation_channel_invitation_id_fkey"
      columns: ["invitation_id"]
isOneToOne: false
      referencedRelation: "invitation"
      referencedColumns: ["id"]
    }
                  ]
                },"join_request": {
                  Row: {
                    "channel_id": string,"created_at": string,"decided_at": string | null,"decided_by": string | null,"expires_at": string,"id": string,"requester_id": string,"status": Database["public"]['Enums']["join_request_status"],"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel_id": string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"expires_at"?: string,"id"?: string,"requester_id": string,"status"?: Database["public"]['Enums']["join_request_status"],"workspace_id": string
                  }
                  Update: {
                    "channel_id"?: string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"expires_at"?: string,"id"?: string,"requester_id"?: string,"status"?: Database["public"]['Enums']["join_request_status"],"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "join_request_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "join_request_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "join_request_requester_id_fkey"
      columns: ["requester_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "join_request_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspace"
      referencedColumns: ["id"]
    }
                  ]
                },"message": {
                  Row: {
                    "author_id": string,"body": string,"change_seq": number,"channel_id": string,"client_msg_id": string,"created_at": string,"deleted_at": string | null,"edited_at": string | null,"id": string,"kind": string,"last_reply_at": string | null,"parent_id": string | null,"reply_count": number,"seq": number,"system_text": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"body": string,"change_seq": number,"channel_id": string,"client_msg_id": string,"created_at"?: string,"deleted_at"?: string | null,"edited_at"?: string | null,"id"?: string,"kind"?: string,"last_reply_at"?: string | null,"parent_id"?: string | null,"reply_count"?: number,"seq": number,"system_text"?: string | null
                  }
                  Update: {
                    "author_id"?: string,"body"?: string,"change_seq"?: number,"channel_id"?: string,"client_msg_id"?: string,"created_at"?: string,"deleted_at"?: string | null,"edited_at"?: string | null,"id"?: string,"kind"?: string,"last_reply_at"?: string | null,"parent_id"?: string | null,"reply_count"?: number,"seq"?: number,"system_text"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "message_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "message_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "message_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "message"
      referencedColumns: ["id"]
    }
                  ]
                },"message_mention": {
                  Row: {
                    "channel_id": string,"message_id": string,"seen_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel_id": string,"message_id": string,"seen_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "channel_id"?: string,"message_id"?: string,"seen_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "message_mention_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "message_mention_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "message"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "message_mention_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"message_pin": {
                  Row: {
                    "channel_id": string,"created_at": string,"message_id": string,"pinned_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel_id": string,"created_at"?: string,"message_id": string,"pinned_by": string
                  }
                  Update: {
                    "channel_id"?: string,"created_at"?: string,"message_id"?: string,"pinned_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "message_pin_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "message_pin_message_id_fkey"
      columns: ["message_id"]
isOneToOne: true
      referencedRelation: "message"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "message_pin_pinned_by_fkey"
      columns: ["pinned_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"message_revision": {
                  Row: {
                    "body": string,"created_at": string,"editor_id": string,"id": string,"message_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"editor_id": string,"id"?: string,"message_id": string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"editor_id"?: string,"id"?: string,"message_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "message_revision_editor_id_fkey"
      columns: ["editor_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "message_revision_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "message"
      referencedColumns: ["id"]
    }
                  ]
                },"profile": {
                  Row: {
                    "avatar_color": number,"avatar_path": string | null,"avatar_updated_at": string | null,"created_at": string,"density": string,"display_name": string,"id": string,"last_workspace_id": string | null,"notify_dms": boolean,"notify_mentions": boolean,"notify_replies": boolean,"theme": string,"time_zone": string | null,"title": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_color": number,"avatar_path"?: string | null,"avatar_updated_at"?: string | null,"created_at"?: string,"density"?: string,"display_name": string,"id": string,"last_workspace_id"?: string | null,"notify_dms"?: boolean,"notify_mentions"?: boolean,"notify_replies"?: boolean,"theme"?: string,"time_zone"?: string | null,"title"?: string | null
                  }
                  Update: {
                    "avatar_color"?: number,"avatar_path"?: string | null,"avatar_updated_at"?: string | null,"created_at"?: string,"density"?: string,"display_name"?: string,"id"?: string,"last_workspace_id"?: string | null,"notify_dms"?: boolean,"notify_mentions"?: boolean,"notify_replies"?: boolean,"theme"?: string,"time_zone"?: string | null,"title"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "profile_last_workspace_id_fkey"
      columns: ["last_workspace_id"]
isOneToOne: false
      referencedRelation: "workspace"
      referencedColumns: ["id"]
    }
                  ]
                },"reaction": {
                  Row: {
                    "channel_id": string,"created_at": string,"emoji": string,"message_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel_id": string,"created_at"?: string,"emoji": string,"message_id": string,"user_id": string
                  }
                  Update: {
                    "channel_id"?: string,"created_at"?: string,"emoji"?: string,"message_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reaction_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reaction_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "message"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reaction_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"reminder": {
                  Row: {
                    "channel_id": string,"created_at": string,"fired_at": string | null,"id": string,"message_id": string,"read_at": string | null,"remind_at": string,"status": string,"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel_id": string,"created_at"?: string,"fired_at"?: string | null,"id"?: string,"message_id": string,"read_at"?: string | null,"remind_at": string,"status"?: string,"user_id": string,"workspace_id": string
                  }
                  Update: {
                    "channel_id"?: string,"created_at"?: string,"fired_at"?: string | null,"id"?: string,"message_id"?: string,"read_at"?: string | null,"remind_at"?: string,"status"?: string,"user_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reminder_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reminder_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "message"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reminder_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reminder_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspace"
      referencedColumns: ["id"]
    }
                  ]
                },"saved_message": {
                  Row: {
                    "channel_id": string,"created_at": string,"message_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel_id": string,"created_at"?: string,"message_id": string,"user_id": string
                  }
                  Update: {
                    "channel_id"?: string,"created_at"?: string,"message_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "saved_message_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "saved_message_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "message"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "saved_message_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"scheduled_message": {
                  Row: {
                    "attempts": number,"author_id": string,"body": string,"channel_id": string,"client_msg_id": string,"created_at": string,"failure_code": string | null,"id": string,"message_id": string | null,"parent_id": string | null,"request_id": string,"send_at": string,"sent_at": string | null,"status": string,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"author_id": string,"body": string,"channel_id": string,"client_msg_id"?: string,"created_at"?: string,"failure_code"?: string | null,"id"?: string,"message_id"?: string | null,"parent_id"?: string | null,"request_id": string,"send_at": string,"sent_at"?: string | null,"status"?: string,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "attempts"?: number,"author_id"?: string,"body"?: string,"channel_id"?: string,"client_msg_id"?: string,"created_at"?: string,"failure_code"?: string | null,"id"?: string,"message_id"?: string | null,"parent_id"?: string | null,"request_id"?: string,"send_at"?: string,"sent_at"?: string | null,"status"?: string,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "scheduled_message_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "scheduled_message_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "scheduled_message_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "message"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "scheduled_message_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "message"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "scheduled_message_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspace"
      referencedColumns: ["id"]
    }
                  ]
                },"sidebar_collapsed": {
                  Row: {
                    "created_at": string,"section": string,"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"section": string,"user_id": string,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"section"?: string,"user_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sidebar_collapsed_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sidebar_collapsed_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspace"
      referencedColumns: ["id"]
    }
                  ]
                },"sidebar_placement": {
                  Row: {
                    "channel_id": string,"created_at": string,"section_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel_id": string,"created_at"?: string,"section_id": string,"user_id": string
                  }
                  Update: {
                    "channel_id"?: string,"created_at"?: string,"section_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sidebar_placement_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sidebar_placement_section_fkey"
      columns: ["section_id","user_id"]
isOneToOne: false
      referencedRelation: "sidebar_section"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "sidebar_placement_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"sidebar_section": {
                  Row: {
                    "collapsed": boolean,"created_at": string,"id": string,"name": string,"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "collapsed"?: boolean,"created_at"?: string,"id"?: string,"name": string,"user_id": string,"workspace_id": string
                  }
                  Update: {
                    "collapsed"?: boolean,"created_at"?: string,"id"?: string,"name"?: string,"user_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sidebar_section_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sidebar_section_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspace"
      referencedColumns: ["id"]
    }
                  ]
                },"sidebar_star": {
                  Row: {
                    "channel_id": string,"created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel_id": string,"created_at"?: string,"user_id": string
                  }
                  Update: {
                    "channel_id"?: string,"created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sidebar_star_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sidebar_star_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"thread_follow": {
                  Row: {
                    "channel_id": string,"following": boolean,"last_read_seq": number,"message_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel_id": string,"following"?: boolean,"last_read_seq"?: number,"message_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "channel_id"?: string,"following"?: boolean,"last_read_seq"?: number,"message_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "thread_follow_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "channel"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "thread_follow_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "message"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "thread_follow_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"user_status": {
                  Row: {
                    "clear_at": string | null,"emoji": string,"text": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "clear_at"?: string | null,"emoji": string,"text"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "clear_at"?: string | null,"emoji"?: string,"text"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_status_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"workspace": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspace_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"workspace_member": {
                  Row: {
                    "joined_at": string,"last_active_at": string | null,"role": Database["public"]['Enums']["workspace_role"],"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "joined_at"?: string,"last_active_at"?: string | null,"role": Database["public"]['Enums']["workspace_role"],"user_id": string,"workspace_id": string
                  }
                  Update: {
                    "joined_at"?: string,"last_active_at"?: string | null,"role"?: Database["public"]['Enums']["workspace_role"],"user_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspace_member_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_member_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspace"
      referencedColumns: ["id"]
    }
                  ]
                },"workspace_member_deactivated": {
                  Row: {
                    "deactivated_at": string,"deactivated_by": string | null,"joined_at": string,"last_active_at": string | null,"role": Database["public"]['Enums']["workspace_role"],"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "deactivated_at"?: string,"deactivated_by"?: string | null,"joined_at": string,"last_active_at"?: string | null,"role": Database["public"]['Enums']["workspace_role"],"user_id": string,"workspace_id": string
                  }
                  Update: {
                    "deactivated_at"?: string,"deactivated_by"?: string | null,"joined_at"?: string,"last_active_at"?: string | null,"role"?: Database["public"]['Enums']["workspace_role"],"user_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspace_member_deactivated_deactivated_by_fkey"
      columns: ["deactivated_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_member_deactivated_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_member_deactivated_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspace"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_invitation":
{ Args: { "p_request_id"?: string,"p_token_hash": string,"p_user": string }; Returns: Json
                           },
"activity_feed":
{ Args: { "p_before_at"?: string,"p_before_id"?: string,"p_limit"?: number,"p_unread_only"?: boolean,"ws": string }; Returns: {
              "author_id": string,"body": string,"channel_id": string,"channel_kind": Database["public"]['Enums']["channel_kind"],"channel_name": string,"channel_visibility": Database["public"]['Enums']["channel_visibility"],"created_at": string,"kind": string,"message_id": string,"muted": boolean,"parent_id": string,"unread": boolean
            }[]
                           },
"activity_unread_count":
{ Args: { "ws": string }; Returns: number
                           },
"add_channel_member":
{ Args: { "p_actor": string,"p_channel": string,"p_request_id"?: string,"p_user": string }; Returns: Json
                           },
"add_dm_participants":
{ Args: { "p_actor": string,"p_channel": string,"p_request_id"?: string,"p_users": (string)[] }; Returns: Json
                           },
"add_reaction":
{ Args: { "p_actor": string,"p_emoji": string,"p_message": string,"p_request_id"?: string }; Returns: Json
                           },
"cancel_reminder":
{ Args: { "p_actor": string,"p_id": string }; Returns: Json
                           },
"channel_preview":
{ Args: { "p_actor": string,"p_channel": string }; Returns: Json
                           },
"clear_avatar":
{ Args: { "p_actor": string }; Returns: Json
                           },
"clear_dnd":
{ Args: { "p_actor": string }; Returns: Json
                           },
"clear_status":
{ Args: { "p_actor": string }; Returns: Json
                           },
"complete_attachment":
{ Args: { "p_actor": string,"p_attachment": string,"p_content_type": string,"p_kind": string }; Returns: Json
                           },
"create_attachment":
{ Args: { "p_actor": string,"p_channel": string,"p_declared_type": string,"p_name": string,"p_size": number }; Returns: Json
                           },
"create_channel":
{ Args: { "p_actor": string,"p_name": string,"p_request_id"?: string,"p_topic"?: string,"p_visibility": string,"p_workspace": string }; Returns: Json
                           },
"create_invitation":
{ Args: { "p_actor": string,"p_channel_ids": (string)[],"p_email": string,"p_request_id"?: string,"p_role": string,"p_token_hash": string,"p_workspace": string }; Returns: Json
                           },
"create_invite_link":
{ Args: { "p_actor": string,"p_channel": string,"p_expires_in_days": number,"p_max_uses": number,"p_request_id"?: string,"p_role": string,"p_token_hash": string }; Returns: Json
                           },
"create_sidebar_section":
{ Args: { "p_actor": string,"p_name": string,"p_workspace": string }; Returns: Json
                           },
"create_workspace":
{ Args: { "p_actor": string,"p_name": string }; Returns: Json
                           },
"decide_join_request":
{ Args: { "p_actor": string,"p_approve": boolean,"p_request": string,"p_request_id"?: string }; Returns: Json
                           },
"delete_message":
{ Args: { "p_actor": string,"p_message": string }; Returns: Json
                           },
"delete_scheduled_message":
{ Args: { "p_actor": string,"p_id": string }; Returns: Json
                           },
"delete_sidebar_section":
{ Args: { "p_actor": string,"p_section": string }; Returns: Json
                           },
"discard_attachment":
{ Args: { "p_actor": string,"p_attachment": string }; Returns: Json
                           },
"dm_candidates":
{ Args: { "prefix": string,"ws": string }; Returns: {
              "avatar_color": number,"display_name": string,"id": string,"role": Database["public"]['Enums']["workspace_role"]
            }[]
                           },
"dm_state":
{ Args: { "ws": string }; Returns: {
              "id": string,"kind": Database["public"]['Enums']["channel_kind"],"last_activity": string,"mention_count": number,"participants": Json,"unread_count": number
            }[]
                           },
"edit_message":
{ Args: { "p_actor": string,"p_body": string,"p_message": string }; Returns: Json
                           },
"find_people":
{ Args: { "q": string,"ws": string }; Returns: {
              "avatar_color": number,"display_name": string,"id": string,"role": Database["public"]['Enums']["workspace_role"]
            }[]
                           },
"finish_attachment_cleanup":
{ Args: { "p_paths": (string)[] }; Returns: Json
                           },
"followed_threads":
{ Args: { "p_before_at"?: string,"p_before_id"?: string,"p_limit"?: number,"ws": string }; Returns: {
              "channel_id": string,"channel_kind": Database["public"]['Enums']["channel_kind"],"channel_name": string,"channel_visibility": Database["public"]['Enums']["channel_visibility"],"last_reply_at": string,"muted": boolean,"reply_count": number,"thread_id": string,"unread_count": number
            }[]
                           },
"invite_link_lookup":
{ Args: { "p_actor"?: string,"p_token_hash": string }; Returns: Json
                           },
"join_channel":
{ Args: { "p_actor": string,"p_channel": string,"p_request_id"?: string }; Returns: Json
                           },
"leave_channel":
{ Args: { "p_actor": string,"p_channel": string,"p_request_id"?: string }; Returns: Json
                           },
"list_members":
{ Args: { "p_actor": string,"p_q"?: string,"p_workspace": string }; Returns: {
              "display_name": string,"email": string,"last_active_at": string,"role": Database["public"]['Enums']["workspace_role"],"status": string,"user_id": string
            }[]
                           },
"lookup_invitation":
{ Args: { "p_token_hash": string }; Returns: Json
                           },
"mark_activity_read":
{ Args: { "p_actor": string,"p_message_ids": (string)[] }; Returns: Json
                           },
"mark_conversations_read":
{ Args: { "p_actor": string,"p_channels": (string)[],"p_seqs": (number)[],"p_workspace": string }; Returns: Json
                           },
"mark_mentions_seen":
{ Args: { "p_actor": string,"p_message_ids": (string)[] }; Returns: Json
                           },
"mark_read":
{ Args: { "p_actor": string,"p_channel": string,"p_seq": number }; Returns: Json
                           },
"mark_reminders_read":
{ Args: { "p_actor": string,"p_ids": (string)[] }; Returns: Json
                           },
"mark_thread_read":
{ Args: { "p_actor": string,"p_message": string }; Returns: Json
                           },
"mark_unread":
{ Args: { "p_actor": string,"p_message": string }; Returns: Json
                           },
"mention_candidates":
{ Args: { "channel": string,"prefix": string }; Returns: {
              "avatar_color": number,"display_name": string,"id": string
            }[]
                           },
"move_to_sidebar_section":
{ Args: { "p_actor": string,"p_channel": string,"p_section": string }; Returns: Json
                           },
"open_workspace":
{ Args: { "p_actor": string,"p_workspace": string }; Returns: Json
                           },
"pin_message":
{ Args: { "p_actor": string,"p_message": string }; Returns: Json
                           },
"post_message":
{ Args: { "p_actor": string,"p_attachments"?: (string)[],"p_body": string,"p_channel": string,"p_client_msg_id": string,"p_parent": string }; Returns: Json
                           },
"redeem_invite_link":
{ Args: { "p_actor": string,"p_request_id"?: string,"p_token_hash": string }; Returns: Json
                           },
"reminder_feed":
{ Args: { "p_before_at"?: string,"p_before_id"?: string,"p_limit"?: number,"ws": string }; Returns: {
              "author_id": string,"body": string,"channel_id": string,"channel_kind": Database["public"]['Enums']["channel_kind"],"channel_name": string,"channel_visibility": Database["public"]['Enums']["channel_visibility"],"fired_at": string,"message_id": string,"parent_id": string,"reminder_id": string,"unread": boolean
            }[]
                           },
"reminder_unread_count":
{ Args: { "ws": string }; Returns: number
                           },
"remove_reaction":
{ Args: { "p_actor": string,"p_emoji": string,"p_message": string }; Returns: Json
                           },
"rename_sidebar_section":
{ Args: { "p_actor": string,"p_name": string,"p_section": string }; Returns: Json
                           },
"rename_workspace":
{ Args: { "p_actor": string,"p_name": string,"p_request_id"?: string,"p_workspace": string }; Returns: Json
                           },
"request_join":
{ Args: { "p_actor": string,"p_channel": string,"p_request_id"?: string }; Returns: Json
                           },
"request_link_invitation":
{ Args: { "p_email": string,"p_invitation_token_hash": string,"p_request_id"?: string,"p_token_hash": string }; Returns: Json
                           },
"resend_invitation":
{ Args: { "p_actor": string,"p_invitation": string,"p_request_id"?: string,"p_token_hash": string }; Returns: Json
                           },
"revoke_invite_link":
{ Args: { "p_actor": string,"p_link": string,"p_request_id"?: string }; Returns: Json
                           },
"run_timers":
{ Args: { "p_limit"?: number }; Returns: Json
                           },
"save_message":
{ Args: { "p_actor": string,"p_message": string }; Returns: Json
                           },
"schedule_message":
{ Args: { "p_actor": string,"p_body": string,"p_channel": string,"p_parent": string,"p_request_id": string,"p_send_at": string }; Returns: Json
                           },
"search_messages":
{ Args: { "p_authors"?: (string)[],"p_before_at"?: string,"p_before_id"?: string,"p_in"?: string,"p_limit"?: number,"p_phrases"?: (string)[],"p_prefix"?: string,"p_words"?: (string)[],"ws": string }; Returns: {
              "author_id": string,"body": string,"channel_id": string,"channel_kind": Database["public"]['Enums']["channel_kind"],"channel_name": string,"channel_visibility": Database["public"]['Enums']["channel_visibility"],"created_at": string,"edited_at": string,"message_id": string,"parent_id": string
            }[]
                           },
"send_scheduled_now":
{ Args: { "p_actor": string,"p_id": string }; Returns: Json
                           },
"set_avatar":
{ Args: { "p_actor": string,"p_path": string }; Returns: Json
                           },
"set_channel_mute":
{ Args: { "p_actor": string,"p_channel": string,"p_muted": boolean }; Returns: Json
                           },
"set_dnd":
{ Args: { "p_actor": string,"p_until": string }; Returns: Json
                           },
"set_dnd_schedule":
{ Args: { "p_actor": string,"p_patch": Json }; Returns: Json
                           },
"set_member_role":
{ Args: { "p_actor": string,"p_request_id"?: string,"p_role": string,"p_user": string,"p_workspace": string }; Returns: Json
                           },
"set_member_status":
{ Args: { "p_active": boolean,"p_actor": string,"p_request_id"?: string,"p_user": string,"p_workspace": string }; Returns: Json
                           },
"set_reminder":
{ Args: { "p_actor": string,"p_message": string,"p_remind_at": string }; Returns: Json
                           },
"set_sidebar_collapsed":
{ Args: { "p_actor": string,"p_collapsed": boolean,"p_section": string,"p_workspace": string }; Returns: Json
                           },
"set_sidebar_star":
{ Args: { "p_actor": string,"p_channel": string,"p_starred": boolean }; Returns: Json
                           },
"set_status":
{ Args: { "p_actor": string,"p_clear_at": string,"p_emoji": string,"p_text": string }; Returns: Json
                           },
"set_thread_follow":
{ Args: { "p_actor": string,"p_following": boolean,"p_message": string }; Returns: Json
                           },
"sidebar_state":
{ Args: { "ws": string }; Returns: {
              "id": string,"mention_count": number,"name": string,"unread_count": number,"visibility": Database["public"]['Enums']["channel_visibility"]
            }[]
                           },
"start_dm":
{ Args: { "p_actor": string,"p_request_id"?: string,"p_users": (string)[],"p_workspace": string }; Returns: Json
                           },
"sweep_attachments":
{ Args: { "p_limit"?: number,"p_older_than"?: string }; Returns: Json
                           },
"thread_unread_count":
{ Args: { "ws": string }; Returns: number
                           },
"touch_member":
{ Args: { "p_actor": string,"p_workspace": string }; Returns: Json
                           },
"unpin_message":
{ Args: { "p_actor": string,"p_message": string }; Returns: Json
                           },
"unread_conversations":
{ Args: { "ws": string }; Returns: {
              "channel_id": string,"kind": Database["public"]['Enums']["channel_kind"],"last_read_seq": number,"latest_at": string,"mention_count": number,"muted": boolean,"name": string,"unread_count": number,"visibility": Database["public"]['Enums']["channel_visibility"]
            }[]
                           },
"unsave_message":
{ Args: { "p_actor": string,"p_message": string }; Returns: Json
                           },
"update_channel_topic":
{ Args: { "p_actor": string,"p_channel": string,"p_topic": string }; Returns: Json
                           },
"update_preferences":
{ Args: { "p_actor": string,"p_patch": Json }; Returns: Json
                           },
"update_profile":
{ Args: { "p_actor": string,"p_patch": Json }; Returns: Json
                           },
"update_scheduled_message":
{ Args: { "p_actor": string,"p_body": string,"p_id": string,"p_send_at": string }; Returns: Json
                           }
          }
          Enums: {
            "audit_outcome": "allowed"|"denied","channel_kind": "channel"|"dm"|"group_dm","channel_visibility": "public"|"private","invitation_status": "pending"|"accepted"|"revoked"|"expired","join_request_status": "pending"|"approved"|"declined"|"expired"|"cancelled","workspace_role": "member"|"admin"|"guest"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "audit_outcome": ["allowed", "denied"],"channel_kind": ["channel", "dm", "group_dm"],"channel_visibility": ["public", "private"],"invitation_status": ["pending", "accepted", "revoked", "expired"],"join_request_status": ["pending", "approved", "declined", "expired", "cancelled"],"workspace_role": ["member", "admin", "guest"]
          }
        }
} as const
