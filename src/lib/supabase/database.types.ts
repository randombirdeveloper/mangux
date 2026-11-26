export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

type TableRelationship = {
  foreignKeyName: string;
  columns: string[];
  isOneToOne?: boolean;
  referencedRelation: string;
  referencedColumns: string[];
};

export type Database = {
  public: {
    Tables: {
      media: {
        Row: {
          id: string;
          kind: string;
          tracking_format: string;
          original_title: string;
          titles: Json;
          overview: Json;
          poster_url: string | null;
          backdrop_url: string | null;
          release_date: string | null;
          release_date_precision: string;
          release_year: number | null;
          release_status: string;
          genres: string[];
          origin_country: string | null;
          original_language: string | null;
          age_rating: string | null;
          total_units: number | null;
          total_volumes: number | null;
          runtime_minutes: number | null;
          average_unit_runtime_minutes: number | null;
          source_rating_provider: string | null;
          source_rating_score: number | null;
          source_rating_scale: number | null;
          source_rating_votes: number | null;
          provider: string;
          attribution: string | null;
          is_manual: boolean;
          owner_user_id: string | null;
          is_tombstoned: boolean;
          tombstoned_at: string | null;
          merged_into_media_id: string | null;
          policy_version: number;
          expires_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          kind: string;
          tracking_format: string;
          original_title: string;
          titles?: Json;
          overview?: Json;
          poster_url?: string | null;
          backdrop_url?: string | null;
          release_date?: string | null;
          release_date_precision?: string;
          release_year?: number | null;
          release_status?: string;
          genres?: string[];
          origin_country?: string | null;
          original_language?: string | null;
          age_rating?: string | null;
          total_units?: number | null;
          total_volumes?: number | null;
          runtime_minutes?: number | null;
          average_unit_runtime_minutes?: number | null;
          source_rating_provider?: string | null;
          source_rating_score?: number | null;
          source_rating_scale?: number | null;
          source_rating_votes?: number | null;
          provider: string;
          attribution?: string | null;
          is_manual?: boolean;
          owner_user_id?: string | null;
          is_tombstoned?: boolean;
          tombstoned_at?: string | null;
          merged_into_media_id?: string | null;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          kind?: string;
          tracking_format?: string;
          original_title?: string;
          titles?: Json;
          overview?: Json;
          poster_url?: string | null;
          backdrop_url?: string | null;
          release_date?: string | null;
          release_date_precision?: string;
          release_year?: number | null;
          release_status?: string;
          genres?: string[];
          origin_country?: string | null;
          original_language?: string | null;
          age_rating?: string | null;
          total_units?: number | null;
          total_volumes?: number | null;
          runtime_minutes?: number | null;
          average_unit_runtime_minutes?: number | null;
          source_rating_provider?: string | null;
          source_rating_score?: number | null;
          source_rating_scale?: number | null;
          source_rating_votes?: number | null;
          provider?: string;
          attribution?: string | null;
          is_manual?: boolean;
          owner_user_id?: string | null;
          is_tombstoned?: boolean;
          tombstoned_at?: string | null;
          merged_into_media_id?: string | null;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      media_aliases: {
        Row: {
          id: string;
          media_id: string;
          alias: string;
          normalized_alias: string;
          locale: string | null;
          is_primary: boolean;
          source_provider: string;
          policy_version: number;
          expires_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          media_id: string;
          alias: string;
          normalized_alias: string;
          locale?: string | null;
          is_primary?: boolean;
          source_provider: string;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          media_id?: string;
          alias?: string;
          normalized_alias?: string;
          locale?: string | null;
          is_primary?: boolean;
          source_provider?: string;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
        };
        Relationships: TableRelationship[];
      };
      media_relations: {
        Row: {
          id: string;
          source_media_id: string;
          target_media_id: string;
          relation_type: string;
          source_provider: string;
          policy_version: number;
          expires_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          source_media_id: string;
          target_media_id: string;
          relation_type: string;
          source_provider: string;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          source_media_id?: string;
          target_media_id?: string;
          relation_type?: string;
          source_provider?: string;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
        };
        Relationships: TableRelationship[];
      };
      provider_items: {
        Row: {
          id: string;
          media_id: string;
          provider: string;
          namespace: string;
          external_id: string;
          fetched_at: string;
          last_checked_at: string;
          policy_version: number;
          expires_at: string | null;
          content_hash: string;
          match_confidence: number;
          is_tombstoned: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          media_id: string;
          provider: string;
          namespace: string;
          external_id: string;
          fetched_at?: string;
          last_checked_at?: string;
          policy_version?: number;
          expires_at?: string | null;
          content_hash: string;
          match_confidence?: number;
          is_tombstoned?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          media_id?: string;
          provider?: string;
          namespace?: string;
          external_id?: string;
          fetched_at?: string;
          last_checked_at?: string;
          policy_version?: number;
          expires_at?: string | null;
          content_hash?: string;
          match_confidence?: number;
          is_tombstoned?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      media_sources: {
        Row: {
          id: string;
          media_id: string;
          field_group: string;
          provider: string;
          namespace: string;
          external_id: string;
          fetched_at: string;
          last_checked_at: string;
          policy_version: number;
          expires_at: string | null;
          content_hash: string;
          match_confidence: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          media_id: string;
          field_group: string;
          provider: string;
          namespace: string;
          external_id: string;
          fetched_at?: string;
          last_checked_at?: string;
          policy_version?: number;
          expires_at?: string | null;
          content_hash: string;
          match_confidence?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          media_id?: string;
          field_group?: string;
          provider?: string;
          namespace?: string;
          external_id?: string;
          fetched_at?: string;
          last_checked_at?: string;
          policy_version?: number;
          expires_at?: string | null;
          content_hash?: string;
          match_confidence?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      media_seasons: {
        Row: {
          id: string;
          media_id: string;
          season_number: number;
          provider_season_id: string | null;
          title: string | null;
          is_special: boolean;
          unit_count: number | null;
          policy_version: number;
          expires_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          media_id: string;
          season_number: number;
          provider_season_id?: string | null;
          title?: string | null;
          is_special?: boolean;
          unit_count?: number | null;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          media_id?: string;
          season_number?: number;
          provider_season_id?: string | null;
          title?: string | null;
          is_special?: boolean;
          unit_count?: number | null;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      media_units: {
        Row: {
          id: string;
          media_id: string;
          season_id: string | null;
          unit_type: string;
          provider_unit_id: string | null;
          number_label: string;
          sort_key: number;
          title: string | null;
          overview: string | null;
          runtime_minutes: number | null;
          runtime_is_estimate: boolean;
          is_special: boolean;
          is_released: boolean;
          release_date: string | null;
          policy_version: number;
          expires_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          media_id: string;
          season_id?: string | null;
          unit_type: string;
          provider_unit_id?: string | null;
          number_label: string;
          sort_key: number;
          title?: string | null;
          overview?: string | null;
          runtime_minutes?: number | null;
          runtime_is_estimate?: boolean;
          is_special?: boolean;
          is_released?: boolean;
          release_date?: string | null;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          media_id?: string;
          season_id?: string | null;
          unit_type?: string;
          provider_unit_id?: string | null;
          number_label?: string;
          sort_key?: number;
          title?: string | null;
          overview?: string | null;
          runtime_minutes?: number | null;
          runtime_is_estimate?: boolean;
          is_special?: boolean;
          is_released?: boolean;
          release_date?: string | null;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      user_media: {
        Row: {
          id: string;
          user_id: string;
          media_id: string;
          media_kind: string;
          tracking_format: string;
          status: string;
          score: number | null;
          is_favorite: boolean;
          private_note: string | null;
          show_in_showcase: boolean;
          active_run_id: string;
          run_count: number;
          chapter_progress_mode: string;
          chapter_counter: number;
          chapter_last_label: string | null;
          volume_count: number;
          is_manual: boolean;
          snapshot_title: string;
          snapshot_poster_url: string | null;
          revision: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          media_id: string;
          media_kind: string;
          tracking_format: string;
          status?: string;
          score?: number | null;
          is_favorite?: boolean;
          private_note?: string | null;
          show_in_showcase?: boolean;
          active_run_id?: string;
          run_count?: number;
          chapter_progress_mode?: string;
          chapter_counter?: number;
          chapter_last_label?: string | null;
          volume_count?: number;
          is_manual?: boolean;
          snapshot_title: string;
          snapshot_poster_url?: string | null;
          revision?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          media_id?: string;
          media_kind?: string;
          tracking_format?: string;
          status?: string;
          score?: number | null;
          is_favorite?: boolean;
          private_note?: string | null;
          show_in_showcase?: boolean;
          active_run_id?: string;
          run_count?: number;
          chapter_progress_mode?: string;
          chapter_counter?: number;
          chapter_last_label?: string | null;
          volume_count?: number;
          is_manual?: boolean;
          snapshot_title?: string;
          snapshot_poster_url?: string | null;
          revision?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      user_unit_progress: {
        Row: {
          id: string;
          user_id: string;
          media_id: string;
          unit_id: string;
          run_id: string;
          unit_type: string;
          runtime_minutes: number | null;
          runtime_is_estimate: boolean;
          completed_at: string;
          undone_at: string | null;
          last_action_id: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          media_id: string;
          unit_id: string;
          run_id: string;
          unit_type: string;
          runtime_minutes?: number | null;
          runtime_is_estimate?: boolean;
          completed_at?: string;
          undone_at?: string | null;
          last_action_id: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          media_id?: string;
          unit_id?: string;
          run_id?: string;
          unit_type?: string;
          runtime_minutes?: number | null;
          runtime_is_estimate?: boolean;
          completed_at?: string;
          undone_at?: string | null;
          last_action_id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      tracking_events: {
        Row: {
          id: string;
          user_id: string;
          action_id: string;
          media_id: string;
          run_id: string;
          event_type: string;
          payload: Json;
          payload_hash: string;
          expected_revision: number;
          resulting_revision: number;
          result_snapshot: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          action_id: string;
          media_id: string;
          run_id: string;
          event_type: string;
          payload: Json;
          payload_hash: string;
          expected_revision: number;
          resulting_revision: number;
          result_snapshot?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          action_id?: string;
          media_id?: string;
          run_id?: string;
          event_type?: string;
          payload?: Json;
          payload_hash?: string;
          expected_revision?: number;
          resulting_revision?: number;
          result_snapshot?: Json;
          created_at?: string;
        };
        Relationships: TableRelationship[];
      };
      profiles: {
        Row: {
          id: string;
          handle: string;
          normalized_handle: string;
          display_name: string;
          bio: string | null;
          avatar_path: string | null;
          public_avatar_url: string | null;
          visibility: string;
          show_stats: boolean;
          show_showcase: boolean;
          is_deleted: boolean;
          deleted_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          handle: string;
          normalized_handle: string;
          display_name: string;
          bio?: string | null;
          avatar_path?: string | null;
          public_avatar_url?: string | null;
          visibility?: string;
          show_stats?: boolean;
          show_showcase?: boolean;
          is_deleted?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          handle?: string;
          normalized_handle?: string;
          display_name?: string;
          bio?: string | null;
          avatar_path?: string | null;
          public_avatar_url?: string | null;
          visibility?: string;
          show_stats?: boolean;
          show_showcase?: boolean;
          is_deleted?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      reserved_handles: {
        Row: {
          normalized_handle: string;
          reason: string;
          created_at: string;
        };
        Insert: {
          normalized_handle: string;
          reason?: string;
          created_at?: string;
        };
        Update: {
          normalized_handle?: string;
          reason?: string;
          created_at?: string;
        };
        Relationships: TableRelationship[];
      };
      retired_handles: {
        Row: {
          normalized_handle: string;
          previous_user_id: string;
          retired_at: string;
        };
        Insert: {
          normalized_handle: string;
          previous_user_id: string;
          retired_at?: string;
        };
        Update: {
          normalized_handle?: string;
          previous_user_id?: string;
          retired_at?: string;
        };
        Relationships: TableRelationship[];
      };
      user_preferences: {
        Row: {
          user_id: string;
          ui_language: string;
          content_language: string;
          discover_region: string;
          theme_mode: string;
          dark_surface: string;
          light_surface: string;
          accent_color: string;
          safe_mode: boolean;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          ui_language?: string;
          content_language?: string;
          discover_region?: string;
          theme_mode?: string;
          dark_surface?: string;
          light_surface?: string;
          accent_color?: string;
          safe_mode?: boolean;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          ui_language?: string;
          content_language?: string;
          discover_region?: string;
          theme_mode?: string;
          dark_surface?: string;
          light_surface?: string;
          accent_color?: string;
          safe_mode?: boolean;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      profile_highlights: {
        Row: {
          id: string;
          user_id: string;
          media_id: string;
          position: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          media_id: string;
          position: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          media_id?: string;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      user_stats: {
        Row: {
          user_id: string;
          total_watch_minutes: number;
          estimated_watch_minutes: number;
          watch_runtime_coverage_ratio: number;
          completed_movies: number;
          completed_episodes: number;
          chapters_read: number;
          volumes_read: number;
          counts_by_kind: Json;
          average_score_out_of_ten: number | null;
          computed_revision: number;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          total_watch_minutes?: number;
          estimated_watch_minutes?: number;
          watch_runtime_coverage_ratio?: number;
          completed_movies?: number;
          completed_episodes?: number;
          chapters_read?: number;
          volumes_read?: number;
          counts_by_kind?: Json;
          average_score_out_of_ten?: number | null;
          computed_revision?: number;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          total_watch_minutes?: number;
          estimated_watch_minutes?: number;
          watch_runtime_coverage_ratio?: number;
          completed_movies?: number;
          completed_episodes?: number;
          chapters_read?: number;
          volumes_read?: number;
          counts_by_kind?: Json;
          average_score_out_of_ten?: number | null;
          computed_revision?: number;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      catalog_search: {
        Row: {
          media_id: string;
          kind: string;
          provider: string;
          normalized_title: string;
          normalized_aliases: string;
          external_id_tokens: string[];
          search_vector: string;
          release_year: number | null;
          genres: string[];
          popularity_score: number;
          source_rating_score: number | null;
          is_adult: boolean;
          is_tombstoned: boolean;
          policy_version: number;
          expires_at: string | null;
          updated_at: string;
        };
        Insert: {
          media_id: string;
          kind: string;
          provider: string;
          normalized_title: string;
          normalized_aliases?: string;
          external_id_tokens?: string[];
          search_vector: string;
          release_year?: number | null;
          genres?: string[];
          popularity_score?: number;
          source_rating_score?: number | null;
          is_adult?: boolean;
          is_tombstoned?: boolean;
          policy_version?: number;
          expires_at?: string | null;
          updated_at?: string;
        };
        Update: {
          media_id?: string;
          kind?: string;
          provider?: string;
          normalized_title?: string;
          normalized_aliases?: string;
          external_id_tokens?: string[];
          search_vector?: string;
          release_year?: number | null;
          genres?: string[];
          popularity_score?: number;
          source_rating_score?: number | null;
          is_adult?: boolean;
          is_tombstoned?: boolean;
          policy_version?: number;
          expires_at?: string | null;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      discovery_shelves: {
        Row: {
          id: string;
          shelf_key: string;
          kind: string | null;
          locale: string;
          region: string;
          sort_mode: string;
          time_window: string | null;
          provider: string;
          media_id: string;
          rank_position: number;
          snapshot_version: string;
          policy_version: number;
          expires_at: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          shelf_key: string;
          kind?: string | null;
          locale: string;
          region: string;
          sort_mode: string;
          time_window?: string | null;
          provider: string;
          media_id: string;
          rank_position: number;
          snapshot_version: string;
          policy_version?: number;
          expires_at?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          shelf_key?: string;
          kind?: string | null;
          locale?: string;
          region?: string;
          sort_mode?: string;
          time_window?: string | null;
          provider?: string;
          media_id?: string;
          rank_position?: number;
          snapshot_version?: string;
          policy_version?: number;
          expires_at?: string | null;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      provider_policy: {
        Row: {
          provider: string;
          policy_version: number;
          kill_switch: boolean;
          default_mode: string;
          field_capabilities: Json;
          allowed_kinds: string[];
          allow_public_profile: boolean;
          allow_client_storage: boolean;
          allow_image_cache: boolean;
          no_store: boolean;
          max_ttl_seconds: number;
          attribution_text: string | null;
          terms_url: string | null;
          verified_at: string | null;
          recheck_due_at: string | null;
          updated_at: string;
        };
        Insert: {
          provider: string;
          policy_version?: number;
          kill_switch?: boolean;
          default_mode?: string;
          field_capabilities?: Json;
          allowed_kinds?: string[];
          allow_public_profile?: boolean;
          allow_client_storage?: boolean;
          allow_image_cache?: boolean;
          no_store?: boolean;
          max_ttl_seconds?: number;
          attribution_text?: string | null;
          terms_url?: string | null;
          verified_at?: string | null;
          recheck_due_at?: string | null;
          updated_at?: string;
        };
        Update: {
          provider?: string;
          policy_version?: number;
          kill_switch?: boolean;
          default_mode?: string;
          field_capabilities?: Json;
          allowed_kinds?: string[];
          allow_public_profile?: boolean;
          allow_client_storage?: boolean;
          allow_image_cache?: boolean;
          no_store?: boolean;
          max_ttl_seconds?: number;
          attribution_text?: string | null;
          terms_url?: string | null;
          verified_at?: string | null;
          recheck_due_at?: string | null;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      provider_checkpoints: {
        Row: {
          id: string;
          provider: string;
          operation: string;
          locale: string;
          region: string;
          cursor_value: string | null;
          window_start: string | null;
          window_end: string | null;
          last_content_hash: string | null;
          policy_version: number;
          status: string;
          retry_count: number;
          next_retry_at: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          provider: string;
          operation: string;
          locale?: string;
          region?: string;
          cursor_value?: string | null;
          window_start?: string | null;
          window_end?: string | null;
          last_content_hash?: string | null;
          policy_version?: number;
          status?: string;
          retry_count?: number;
          next_retry_at?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          provider?: string;
          operation?: string;
          locale?: string;
          region?: string;
          cursor_value?: string | null;
          window_start?: string | null;
          window_end?: string | null;
          last_content_hash?: string | null;
          policy_version?: number;
          status?: string;
          retry_count?: number;
          next_retry_at?: string | null;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      catalog_dead_letter_jobs: {
        Row: {
          id: string;
          job_key: string;
          provider: string;
          operation: string;
          job_payload: Json;
          error_code: string;
          error_message: string;
          attempt_count: number;
          failed_at: string;
          resolved_at: string | null;
        };
        Insert: {
          id?: string;
          job_key: string;
          provider: string;
          operation: string;
          job_payload: Json;
          error_code: string;
          error_message: string;
          attempt_count?: number;
          failed_at?: string;
          resolved_at?: string | null;
        };
        Update: {
          id?: string;
          job_key?: string;
          provider?: string;
          operation?: string;
          job_payload?: Json;
          error_code?: string;
          error_message?: string;
          attempt_count?: number;
          failed_at?: string;
          resolved_at?: string | null;
        };
        Relationships: TableRelationship[];
      };
      merge_candidates: {
        Row: {
          id: string;
          left_media_id: string;
          right_media_id: string;
          confidence: number;
          match_reason: string;
          status: string;
          reviewed_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          left_media_id: string;
          right_media_id: string;
          confidence: number;
          match_reason: string;
          status?: string;
          reviewed_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          left_media_id?: string;
          right_media_id?: string;
          confidence?: number;
          match_reason?: string;
          status?: string;
          reviewed_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      guest_merge_batches: {
        Row: {
          id: string;
          user_id: string;
          batch_id: string;
          payload_hash: string;
          merged_count: number;
          conflict_count: number;
          result_summary: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          batch_id: string;
          payload_hash: string;
          merged_count?: number;
          conflict_count?: number;
          result_summary?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          batch_id?: string;
          payload_hash?: string;
          merged_count?: number;
          conflict_count?: number;
          result_summary?: Json;
          created_at?: string;
        };
        Relationships: TableRelationship[];
      };
      account_export_requests: {
        Row: {
          id: string;
          user_id: string;
          status: string;
          storage_object_path: string | null;
          requested_at: string;
          completed_at: string | null;
          expires_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          status?: string;
          storage_object_path?: string | null;
          requested_at?: string;
          completed_at?: string | null;
          expires_at?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          status?: string;
          storage_object_path?: string | null;
          requested_at?: string;
          completed_at?: string | null;
          expires_at?: string | null;
        };
        Relationships: TableRelationship[];
      };
      account_deletion_requests: {
        Row: {
          id: string;
          user_id: string;
          status: string;
          confirmation_token_hash: string;
          requested_at: string;
          completed_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          status?: string;
          confirmation_token_hash: string;
          requested_at?: string;
          completed_at?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          status?: string;
          confirmation_token_hash?: string;
          requested_at?: string;
          completed_at?: string | null;
        };
        Relationships: TableRelationship[];
      };
    };
    Views: Record<string, never>;
    Functions: {
      get_public_profile_by_handle: {
        Args: {
          p_handle: string;
        };
        Returns: Json | null;
      };
      apply_tracking_action: {
        Args: {
          p_action_id: string;
          p_payload_hash: string;
          p_expected_revision: number;
          p_action: Json;
        };
        Returns: Json;
      };
      merge_guest_batch: {
        Args: {
          p_batch_id: string;
          p_payload: Json;
        };
        Returns: Json;
      };
      update_public_profile: {
        Args: {
          p_display_name: string;
          p_handle: string;
          p_bio: string | null;
          p_visibility: string;
          p_show_stats: boolean;
          p_show_showcase: boolean;
          p_highlight_media_ids: string[];
        };
        Returns: Json;
      };
      request_account_export: {
        Args: Record<string, never>;
        Returns: Json;
      };
      request_account_deletion: {
        Args: {
          p_confirmation: string;
        };
        Returns: Json;
      };
      purge_provider_content: {
        Args: {
          p_provider: string;
          p_min_policy_version: number;
        };
        Returns: Json;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
